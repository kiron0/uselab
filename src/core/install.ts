import chalk from "chalk";
import fs from "fs-extra";
import ora from "ora";
import path from "path";

import { CLI_CONFIG } from "./config";
import { InstallOptions, RegistryItem, registryItemSchema } from "./types";
import {
  detectHookSource,
  hasLanguageVariants,
  resolveInstallLanguage,
  ensureHooksDir,
  fetchHookFromUrl,
  fetchRegistryIndex,
  fileExists,
  findSimilarHooks,
  formatHookName,
  getHooksDir,
  getImportPathFromProjectRoot,
  getPackageManager,
  hasNextDependency,
  installDependencies,
  normalizeRegistryFileForLanguage,
  promptForConfirmation,
  readHookFromLocalPath,
  removeUseClientDirective,
  resolveHookInstallPath,
  validateHookName,
} from "./utils";

class InstallationError extends Error {
  constructor(
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = "InstallationError";
  }
}

class NetworkError extends Error {
  constructor(
    message: string,
    public readonly originalError?: unknown,
  ) {
    super(message);
    this.name = "NetworkError";
  }
}

const registryItemCache = new Map<string, RegistryItem>();

interface TransactionState {
  writtenFiles: string[];
  tempFiles: string[];
  fileBackups: Map<string, string | null>;
  installedDependencies: {
    dependencies: string[];
    devDependencies: string[];
  };
}

const RETRY_CONFIG = {
  maxRetries: 3,
  initialDelay: 1000,
  maxDelay: 10000,
  backoffMultiplier: 2,
} as const;

const NETWORK_TIMEOUT = 30000;

async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  operation: string,
  maxRetries: number = RETRY_CONFIG.maxRetries,
): Promise<T> {
  let lastError: unknown;
  let delay: number = RETRY_CONFIG.initialDelay;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (error instanceof InstallationError) {
        throw error;
      }
      if (attempt < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, delay));
        delay = Math.min(
          delay * RETRY_CONFIG.backoffMultiplier,
          RETRY_CONFIG.maxDelay,
        );
      }
    }
  }

  throw new NetworkError(
    `Failed to ${operation} after ${maxRetries + 1} attempts`,
    lastError,
  );
}

async function fetchWithTimeout(
  url: string,
  timeout: number = NETWORK_TIMEOUT,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": `${CLI_CONFIG.name}/${CLI_CONFIG.version}`,
        Accept: "application/json",
      },
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new NetworkError(`Request timeout after ${timeout}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchRegistryItemWithRetry(
  hookName: string,
): Promise<RegistryItem> {
  if (registryItemCache.has(hookName)) {
    return registryItemCache.get(hookName) as RegistryItem;
  }

  return retryWithBackoff(async () => {
    const url = `${CLI_CONFIG.registryUrl}/k/hooks/${hookName}.json`;
    const response = await fetchWithTimeout(url);

    if (!response.ok) {
      if (response.status === 404) {
        throw new InstallationError(
          `Hook '${hookName}' not found in registry`,
          "NOT_FOUND",
        );
      }
      throw new NetworkError(
        `Failed to fetch hook '${hookName}': HTTP ${response.status}`,
      );
    }

    const data = await response.json();
    const validated = registryItemSchema.safeParse(data);

    if (!validated.success) {
      throw new InstallationError(
        `Invalid registry item format for '${hookName}'`,
        "INVALID_FORMAT",
      );
    }

    registryItemCache.set(hookName, validated.data);
    return validated.data;
  }, `fetch registry item '${hookName}'`);
}

async function writeFileAtomic(
  filePath: string,
  content: string,
  transaction: TransactionState,
): Promise<void> {
  const tempPath = `${filePath}.tmp.${Date.now()}.${Math.random().toString(36).substring(7)}`;
  transaction.tempFiles.push(tempPath);

  try {
    if (!transaction.fileBackups.has(filePath)) {
      if (await fs.pathExists(filePath)) {
        transaction.fileBackups.set(
          filePath,
          await fs.readFile(filePath, "utf-8"),
        );
      } else {
        transaction.fileBackups.set(filePath, null);
      }
    }

    await fs.ensureDir(path.dirname(filePath));
    await fs.writeFile(tempPath, content, "utf-8");
    await fs.move(tempPath, filePath, { overwrite: true });
    if (!transaction.writtenFiles.includes(filePath)) {
      transaction.writtenFiles.push(filePath);
    }
    transaction.tempFiles = transaction.tempFiles.filter((f) => f !== tempPath);
  } catch (error) {
    if (await fs.pathExists(tempPath)) {
      await fs.remove(tempPath).catch(() => {});
    }
    throw error;
  }
}

async function rollbackTransaction(
  transaction: TransactionState,
): Promise<void> {
  if (
    transaction.writtenFiles.length === 0 &&
    transaction.tempFiles.length === 0
  ) {
    return;
  }

  const errors: string[] = [];

  for (const file of [...transaction.writtenFiles].reverse()) {
    try {
      const backup = transaction.fileBackups.get(file);

      if (backup === undefined || backup === null) {
        if (await fs.pathExists(file)) {
          await fs.remove(file);
        }
      } else {
        await fs.ensureDir(path.dirname(file));
        await fs.writeFile(file, backup, "utf-8");
      }
    } catch (error) {
      errors.push(`Failed to remove ${file}: ${error}`);
    }
  }

  for (const tempFile of transaction.tempFiles) {
    try {
      if (await fs.pathExists(tempFile)) {
        await fs.remove(tempFile);
      }
    } catch (error) {
      errors.push(`Failed to remove temp file ${tempFile}: ${error}`);
    }
  }

  if (errors.length > 0) {
    console.error(chalk.red("Rollback completed with some errors:"));
    errors.forEach((err) => console.error(chalk.gray(`  ${err}`)));
  }
}

async function shouldSkipWrite(
  filePath: string,
  content: string,
): Promise<boolean> {
  if (!(await fs.pathExists(filePath))) {
    return false;
  }

  try {
    const existing = await fs.readFile(filePath, "utf-8");
    return existing === content;
  } catch {
    return false;
  }
}

async function assertSafeInstallPath(
  hooksDir: string,
  filePath: string,
): Promise<void> {
  const resolvedHooksDir = path.resolve(hooksDir);
  const relativePath = path.relative(resolvedHooksDir, path.resolve(filePath));
  const realHooksDir = await fs.realpath(resolvedHooksDir);
  let currentPath = realHooksDir;

  for (const segment of relativePath.split(path.sep).slice(0, -1)) {
    currentPath = path.join(currentPath, segment);

    if (!(await fs.pathExists(currentPath))) {
      continue;
    }

    const realCurrentPath = await fs.realpath(currentPath);
    if (
      realCurrentPath !== realHooksDir &&
      !realCurrentPath.startsWith(`${realHooksDir}${path.sep}`)
    ) {
      throw new InstallationError(
        `Invalid hook target path: ${filePath}. Symlink resolves outside ${hooksDir}.`,
        "INVALID_TARGET_PATH",
      );
    }

    currentPath = realCurrentPath;
  }
}

const gracefulInstallationShutdown = async (transaction?: TransactionState) => {
  console.log();
  console.log(chalk.yellow("⏹️  Installation interrupted"));

  if (
    transaction &&
    (transaction.writtenFiles.length > 0 || transaction.tempFiles.length > 0)
  ) {
    console.log(chalk.yellow("Cleaning up installed files..."));
    await rollbackTransaction(transaction).catch(() => {});
  }

  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
  process.exit(0);
};

let currentTransaction: TransactionState | undefined;

const shutdownHandler = () => {
  gracefulInstallationShutdown(currentTransaction);
};

process.on("SIGINT", shutdownHandler);
process.on("SIGTERM", shutdownHandler);
process.on("SIGQUIT", shutdownHandler);

export async function installHook(options: InstallOptions): Promise<void> {
  const transaction: TransactionState = {
    writtenFiles: [],
    tempFiles: [],
    fileBackups: new Map(),
    installedDependencies: {
      dependencies: [],
      devDependencies: [],
    },
  };

  currentTransaction = transaction;

  const cwd = options.cwd || process.cwd();
  const overwriteFlag = Boolean(options.overwrite || options.yes);
  const installLanguage = await resolveInstallLanguage(options, cwd);
  let warnedAboutLegacyJsInstall = false;
  const resolveFileForInstall = (
    file: NonNullable<RegistryItem["files"]>[number],
  ) => {
    if (
      installLanguage === "js" &&
      !hasLanguageVariants(file) &&
      !warnedAboutLegacyJsInstall
    ) {
      console.log(
        chalk.yellow(
          "Warning: Installing a legacy hook without a dedicated JS variant. Using the original file content as-is.",
        ),
      );
      warnedAboutLegacyJsInstall = true;
    }

    return normalizeRegistryFileForLanguage(file, installLanguage);
  };

  const hookSource = detectHookSource(options.hook);
  let hookName: string;
  let registryItem: RegistryItem;

  try {
    if (hookSource === "registry") {
      hookName = formatHookName(options.hook);
      if (!validateHookName(hookName)) {
        throw new InstallationError(
          `Invalid hook name: ${options.hook}. Hook names should be in kebab-case or camelCase format (e.g., use-battery, useBattery)`,
          "INVALID_HOOK_NAME",
        );
      }
    } else {
      hookName = options.hook;
    }

    const packageJsonPath = path.join(cwd, "package.json");
    if (!(await fileExists(packageJsonPath))) {
      throw new InstallationError(
        "No package.json found. Please run this command in a project directory containing package.json.",
        "NO_PACKAGE_JSON",
      );
    }

    const hooksDir = options.path
      ? path.resolve(cwd, options.path)
      : await getHooksDir(cwd);
    await ensureHooksDir(hooksDir);

    try {
      const testFile = path.join(hooksDir, `.test-${Date.now()}`);
      await fs.writeFile(testFile, "test");
      await fs.remove(testFile);
    } catch (error) {
      throw new InstallationError(
        `Cannot write to hooks directory: ${hooksDir}. Please check permissions.`,
        "PERMISSION_DENIED",
      );
    }

    const installRegistryDependencies = async (
      dependencies: string[],
      installedHooks: Set<string> = new Set(),
    ): Promise<void> => {
      for (const depHookNameRaw of dependencies) {
        const depHookName = formatHookName(depHookNameRaw);

        if (installedHooks.has(depHookName)) {
          continue;
        }

        installedHooks.add(depHookName);

        const depSpinner = ora(
          `Installing dependency: ${depHookName}...`,
        ).start();

        try {
          const depRegistryItem = await fetchRegistryItemWithRetry(depHookName);

          if (
            depRegistryItem.registryDependencies &&
            depRegistryItem.registryDependencies.length > 0
          ) {
            await installRegistryDependencies(
              depRegistryItem.registryDependencies,
              installedHooks,
            );
          }

          const depHookFiles = depRegistryItem.files || [];
          const hasNext = await hasNextDependency(cwd);

          for (const originalFile of depHookFiles) {
            const file = resolveFileForInstall(originalFile);
            const targetPath = resolveHookInstallPath(
              hooksDir,
              file.path,
              file.target,
            );
            await assertSafeInstallPath(hooksDir, targetPath);

            if (file.content !== undefined) {
              let content = file.content;

              if (!hasNext) {
                content = removeUseClientDirective(content);
              }

              if (await shouldSkipWrite(targetPath, content)) {
                continue;
              }

              await writeFileAtomic(targetPath, content, transaction);
            }
          }

          depSpinner.succeed(`Installed dependency: ${depHookName}`);
        } catch (error) {
          depSpinner.fail(`Failed to install dependency: ${depHookName}`);

          if (
            error instanceof InstallationError &&
            error.code === "NOT_FOUND"
          ) {
            throw error;
          }

          console.error(
            chalk.yellow(
              `Warning: Could not install registry dependency ${depHookName}. The hook may not work correctly.`,
            ),
          );
          console.error(
            chalk.gray(
              `Error: ${error instanceof Error ? error.message : String(error)}`,
            ),
          );
        }
      }
    };

    const spinner = ora(
      hookSource === "url"
        ? `Fetching hook from URL...`
        : hookSource === "local"
          ? `Reading hook from local path...`
          : `Fetching ${hookName} from registry...`,
    ).start();

    try {
      if (hookSource === "url") {
        const hookData = await fetchHookFromUrl(options.hook);
        const validated = registryItemSchema.safeParse(hookData);
        if (!validated.success) {
          throw new InstallationError(
            `Invalid hook format from URL: ${validated.error.message}`,
            "INVALID_FORMAT",
          );
        }
        registryItem = validated.data;
        hookName = registryItem.name || path.basename(options.hook, ".json");
        spinner.succeed(`Fetched hook from URL`);
      } else if (hookSource === "local") {
        const hookData = await readHookFromLocalPath(options.hook, cwd);
        const validated = registryItemSchema.safeParse(hookData);
        if (!validated.success) {
          throw new InstallationError(
            `Invalid hook format in local file: ${validated.error.message}`,
            "INVALID_FORMAT",
          );
        }
        registryItem = validated.data;
        hookName = registryItem.name || path.basename(options.hook, ".json");
        spinner.succeed(`Read hook from local path`);
      } else {
        registryItem = await fetchRegistryItemWithRetry(hookName);
        spinner.succeed(`Fetched ${hookName} from registry`);
      }
    } catch (error) {
      spinner.fail(
        hookSource === "url"
          ? `Failed to fetch hook from URL`
          : hookSource === "local"
            ? `Failed to read hook from local path`
            : `Failed to fetch ${hookName}`,
      );
      throw error;
    }

    if (
      registryItem.registryDependencies &&
      registryItem.registryDependencies.length > 0
    ) {
      spinner.start("Installing registry dependencies...");
      try {
        await installRegistryDependencies(registryItem.registryDependencies);
        spinner.succeed("Registry dependencies installed");
      } catch (error) {
        spinner.fail("Failed to install registry dependencies");
        throw error;
      }
    }

    const hookFiles = registryItem.files || [];
    const hookFileTargets = hookFiles.map((originalFile) => {
      const file = resolveFileForInstall(originalFile);

      try {
        return {
          file,
          targetPath: resolveHookInstallPath(hooksDir, file.path, file.target),
        };
      } catch (error) {
        throw new InstallationError(
          error instanceof Error
            ? error.message
            : `Invalid hook target path for ${file.path}`,
          "INVALID_TARGET_PATH",
        );
      }
    });

    await Promise.all(
      hookFileTargets.map(({ targetPath }) =>
        assertSafeInstallPath(hooksDir, targetPath),
      ),
    );
    const existingFiles: string[] = [];

    for (const { targetPath } of hookFileTargets) {
      if (await fileExists(targetPath)) {
        existingFiles.push(targetPath);
      }
    }

    if (existingFiles.length > 0) {
      if (overwriteFlag) {
        const reason =
          options.overwrite && options.yes
            ? "--overwrite and --yes set"
            : options.overwrite
              ? "--overwrite set"
              : "--yes set (auto-overwrite)";
        console.log(chalk.yellow(`Overwriting existing files (${reason})...`));
      } else {
        console.log(chalk.yellow("The following files already exist:"));
        existingFiles.forEach((file) => console.log(chalk.gray(`  ${file}`)));

        const shouldOverwrite = await promptForConfirmation(
          "Do you want to overwrite them?",
        );
        if (!shouldOverwrite) {
          console.log(chalk.yellow("Installation cancelled."));
          currentTransaction = undefined;
          return;
        }
      }
    }

    spinner.start("Installing hook files...");

    const hasNext = await hasNextDependency(cwd);
    let filesInstalled = 0;
    const totalFiles = hookFiles.length;

    for (let i = 0; i < hookFileTargets.length; i++) {
      const { file, targetPath } = hookFileTargets[i];

      if (file.content !== undefined) {
        spinner.text = `Installing hook files... (${i + 1}/${totalFiles}) ${path.basename(file.path)}`;

        let content = file.content;

        if (!hasNext) {
          content = removeUseClientDirective(content);
        }

        if (await shouldSkipWrite(targetPath, content)) {
          continue;
        }

        await writeFileAtomic(targetPath, content, transaction);
        filesInstalled++;
      } else {
        console.log(
          chalk.yellow(`Skipping ${file.path} - no content provided`),
        );
      }
    }

    spinner.succeed(
      `Hook files installed successfully (${filesInstalled} file${filesInstalled !== 1 ? "s" : ""})`,
    );

    const dependencies = registryItem.dependencies || [];
    const devDependencies = registryItem.devDependencies || [];

    if (dependencies.length > 0 || devDependencies.length > 0) {
      const totalDeps = dependencies.length + devDependencies.length;
      spinner.start(
        `Installing dependencies... (${totalDeps} package${totalDeps !== 1 ? "s" : ""})`,
      );
      const packageManager = await getPackageManager(cwd);

      try {
        if (dependencies.length > 0) {
          spinner.text = `Installing ${dependencies.length} dependency${dependencies.length !== 1 ? "ies" : ""}...`;
        }
        if (devDependencies.length > 0) {
          spinner.text = `Installing ${devDependencies.length} dev dependency${devDependencies.length !== 1 ? "ies" : ""}...`;
        }

        await installDependencies(
          dependencies,
          devDependencies,
          cwd,
          packageManager,
        );
        transaction.installedDependencies.dependencies = dependencies;
        transaction.installedDependencies.devDependencies = devDependencies;

        const depList: string[] = [];
        if (dependencies.length > 0) {
          depList.push(
            `${dependencies.length} dependency${dependencies.length !== 1 ? "ies" : ""}`,
          );
        }
        if (devDependencies.length > 0) {
          depList.push(
            `${devDependencies.length} dev dependency${devDependencies.length !== 1 ? "ies" : ""}`,
          );
        }

        spinner.succeed(
          `Dependencies installed successfully (${depList.join(", ")})`,
        );
      } catch (error) {
        spinner.fail("Failed to install dependencies");
        console.error(
          chalk.red(
            `Error: ${error instanceof Error ? error.message : String(error)}`,
          ),
        );
        console.log();
        console.log(
          chalk.yellow("💡 You may need to install dependencies manually:"),
        );
        console.log();

        if (dependencies.length > 0) {
          console.log(
            chalk.cyan(`  ${packageManager} install ${dependencies.join(" ")}`),
          );
        }

        if (devDependencies.length > 0) {
          console.log(
            chalk.cyan(
              `  ${packageManager} install -D ${devDependencies.join(" ")}`,
            ),
          );
        }
      }
    }

    console.log(chalk.green(`\n✅ Hook "${hookName}" installed successfully!`));
    console.log(chalk.gray(`\nFiles installed to: ${hooksDir}`));

    if (registryItem.description) {
      console.log(chalk.blue(`\nDescription: ${registryItem.description}`));
    }

    console.log(
      chalk.gray("\nYou can now import and use the hook in your components:"),
    );

    const hookFunctionName = hookName
      .split("-")
      .map((part, idx) =>
        idx === 0
          ? part.toLowerCase()
          : part.charAt(0).toUpperCase() + part.slice(1),
      )
      .join("");

    const firstTargetPath = hookFileTargets[0]?.targetPath || "";
    const importPath = firstTargetPath
      ? getImportPathFromProjectRoot(cwd, firstTargetPath)
      : `./hooks/${hookName}`;

    console.log(
      chalk.cyan(`\nimport { ${hookFunctionName} } from "${importPath}"`),
    );

    console.log();
    console.log(chalk.green("🎉 Installation completed successfully!"));
    console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
    console.log(chalk.gray("Happy coding! 🚀"));
    console.log();

    currentTransaction = undefined;
  } catch (error) {
    currentTransaction = undefined;

    if (transaction.writtenFiles.length > 0) {
      console.log();
      console.log(chalk.yellow("Rolling back installation..."));
      await rollbackTransaction(transaction);
    }

    if (error instanceof InstallationError) {
      if (error.code === "NOT_FOUND") {
        const formattedHookName = formatHookName(options.hook);
        console.error(
          chalk.red(
            `❌ Hook "${formattedHookName}" not found in the registry.`,
          ),
        );
        console.log();

        try {
          const searchSpinner = ora("Searching for similar hooks...").start();
          const registry = await fetchRegistryIndex();
          const allHooks = registry.items || [];
          searchSpinner.stop();

          const similarHooks = findSimilarHooks(formattedHookName, allHooks, 5);

          if (similarHooks.length > 0) {
            console.log(chalk.yellow("💡 Did you mean one of these?"));
            console.log();
            similarHooks.forEach((hook: RegistryItem, index: number) => {
              const title = hook.title || hook.name;
              const description = hook.description || "";
              console.log(
                chalk.cyan(`  ${index + 1}. ${hook.name}`) +
                  (title !== hook.name ? chalk.gray(` - ${title}`) : ""),
              );
              if (description && description !== title) {
                console.log(chalk.gray(`     ${description}`));
              }
            });
            console.log();
            console.log(chalk.gray("Quick fix:"));
            console.log(
              chalk.cyan(
                `  npx ${CLI_CONFIG.packageName} add ${similarHooks[0].name}`,
              ),
            );
            console.log();
          } else {
            console.log(chalk.gray("No similar hooks found."));
            console.log();
          }
        } catch (searchError) {
          console.log(chalk.gray("Unable to search for similar hooks."));
          console.log();
        }

        console.log(chalk.gray("💡 Available options:"));
        console.log(chalk.cyan("  • Check the spelling of the hook name"));
        console.log(
          chalk.cyan(
            "  • Use kebab-case format (e.g., use-battery, use-toggle, use-network-status)",
          ),
        );
        console.log(chalk.cyan("  • See all available hooks:"));
        console.log(chalk.cyan(`    npx ${CLI_CONFIG.packageName} list`));
        console.log(chalk.cyan("  • Search for hooks:"));
        console.log(
          chalk.cyan(`    npx ${CLI_CONFIG.packageName} search <query>`),
        );
        console.log();
        console.log(chalk.gray("Or visit the registry:"));
        console.log(chalk.cyan(`${CLI_CONFIG.registryUrl}/docs/hooks`));
      } else if (error.code === "INVALID_HOOK_NAME") {
        console.error(chalk.red(`❌ ${error.message}`));
        console.log();
        console.log(chalk.yellow("💡 Quick fix:"));
        console.log(
          chalk.cyan(
            "  • Use kebab-case: use-network-status, use-counter, use-toggle",
          ),
        );
        console.log(
          chalk.cyan(
            "  • Or camelCase: useNetworkStatus, useCounter, useToggle",
          ),
        );
        console.log();
        console.log(chalk.gray("See all available hooks:"));
        console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} list`));
      } else if (error.code === "INVALID_FORMAT") {
        console.error(chalk.red(`❌ ${error.message}`));
        console.log();
        console.log(chalk.yellow("💡 The hook file must be a valid JSON file"));
        console.log(
          chalk.cyan(
            "  • For URLs: Ensure the URL points to a valid JSON file",
          ),
        );
        console.log(
          chalk.cyan(
            "  • For local paths: Ensure the file contains valid JSON matching the registry hook format",
          ),
        );
        console.log();
        console.log(chalk.gray("See hook format documentation:"));
        console.log(chalk.cyan(`${CLI_CONFIG.registryUrl}/docs/hooks`));
      } else if (error.code === "INVALID_TARGET_PATH") {
        console.error(chalk.red(`❌ ${error.message}`));
        console.log();
        console.log(
          chalk.yellow(
            "💡 Hook target paths must stay inside the configured hooks directory.",
          ),
        );
        console.log(
          chalk.cyan(
            "  • Remove absolute paths or ../ segments from registry hook targets",
          ),
        );
      } else {
        console.error(chalk.red(`❌ Error: ${error.message}`));
        if (error.code) {
          console.log(chalk.gray(`Error code: ${error.code}`));
        }
      }
    } else if (error instanceof NetworkError) {
      console.error(chalk.red(`❌ Network error: ${error.message}`));
      if (error.originalError) {
        console.error(chalk.gray(`Details: ${error.originalError}`));
      }
      console.log();
      console.log(chalk.yellow("💡 Possible solutions:"));
      console.log(chalk.cyan("  • Check your internet connection"));
      console.log(chalk.cyan("  • Verify the registry URL is accessible"));
      console.log(chalk.cyan("  • Try again in a few moments"));
      console.log(
        chalk.cyan(
          `  • Check if ${CLI_CONFIG.registryUrl} is accessible in your browser`,
        ),
      );
    } else {
      console.error(
        chalk.red(
          `Error: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
    }

    console.log();
    console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
    console.log(chalk.gray("Happy coding! 🚀"));
    console.log();
    process.exit(1);
  }
}
