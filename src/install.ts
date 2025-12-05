import path from "path";
import chalk from "chalk";
import ora from "ora";

import { CLI_CONFIG } from "./config";
import {
  ensureHooksDir,
  fetchRegistryIndex,
  fetchRegistryItem,
  fileExists,
  findSimilarHooks,
  formatHookName,
  getHooksDir,
  hasNextDependency,
  installDependencies,
  InstallOptions,
  promptForConfirmation,
  removeUseClientDirective,
  validateHookName,
  writeFile,
} from "./utils";

const gracefulInstallationShutdown = () => {
  console.log();
  console.log(chalk.yellow("⏹️  Installation interrupted"));
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
  process.exit(0);
};

process.on("SIGINT", gracefulInstallationShutdown);
process.on("SIGTERM", gracefulInstallationShutdown);
process.on("SIGQUIT", gracefulInstallationShutdown);

export async function installHook(options: InstallOptions): Promise<void> {
  const cwd = options.cwd || process.cwd();
  const hookName = formatHookName(options.hook);

  if (!validateHookName(hookName)) {
    console.error(chalk.red(`Invalid hook name: ${options.hook}`));
    console.error(
      chalk.yellow(
        "Hook names should be in camelCase (e.g., useBattery) or kebab-case format (e.g., use-battery)",
      ),
    );
    process.exit(1);
  }

  const packageJsonPath = path.join(cwd, "package.json");
  if (!(await fileExists(packageJsonPath))) {
    console.error(
      chalk.red(
        "No package.json found. Please run this command in a Node.js project.",
      ),
    );
    process.exit(1);
  }

  const hooksDir = await getHooksDir(cwd);

  await ensureHooksDir(hooksDir);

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
        const depRegistryItem = await fetchRegistryItem(depHookName);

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

        for (const file of depHookFiles) {
          const targetPath = path.join(hooksDir, path.basename(file.path));

          if (file.content) {
            let content = file.content;

            if (!hasNext) {
              content = removeUseClientDirective(content);
            }

            await writeFile(targetPath, content);
          }
        }

        depSpinner.succeed(`Installed dependency: ${depHookName}`);
      } catch (error) {
        depSpinner.fail(`Failed to install dependency: ${depHookName}`);
        console.error(
          chalk.yellow(
            `Warning: Could not install registry dependency ${depHookName}. The hook may not work correctly.`,
          ),
        );
        console.error(chalk.gray(`Error: ${error}`));
      }
    }
  };

  const spinner = ora(`Fetching ${hookName} from registry...`).start();

  try {
    const registryItem = await fetchRegistryItem(hookName);
    spinner.succeed(`Fetched ${hookName} from registry`);

    if (
      registryItem.registryDependencies &&
      registryItem.registryDependencies.length > 0
    ) {
      spinner.start("Installing registry dependencies...");
      await installRegistryDependencies(registryItem.registryDependencies);
      spinner.succeed("Registry dependencies installed");
    }

    const hookFiles = registryItem.files || [];
    const existingFiles: string[] = [];

    for (const file of hookFiles) {
      const targetPath = path.join(hooksDir, path.basename(file.path));
      if (await fileExists(targetPath)) {
        existingFiles.push(targetPath);
      }
    }

    if (existingFiles.length > 0) {
      if (options.overwrite) {
        console.log(chalk.yellow("Overwriting existing files..."));
      } else if (options.yes) {
        console.log(
          chalk.yellow("Files already exist, skipping installation."),
        );
        return;
      } else {
        console.log(chalk.yellow("The following files already exist:"));
        existingFiles.forEach((file) => console.log(chalk.gray(`  ${file}`)));

        const shouldOverwrite = await promptForConfirmation(
          "Do you want to overwrite them?",
        );
        if (!shouldOverwrite) {
          console.log(chalk.yellow("Installation cancelled."));
          return;
        }
      }
    }

    spinner.start("Installing hook files...");

    const hasNext = await hasNextDependency(cwd);

    for (const file of hookFiles) {
      const targetPath = path.join(hooksDir, path.basename(file.path));

      if (file.content) {
        let content = file.content;

        if (!hasNext) {
          content = removeUseClientDirective(content);
        }

        await writeFile(targetPath, content);
      } else {
        console.log(
          chalk.yellow(`Skipping ${file.path} - no content provided`),
        );
      }
    }

    spinner.succeed("Hook files installed successfully");

    const dependencies = registryItem.dependencies || [];
    const devDependencies = registryItem.devDependencies || [];

    if (dependencies.length > 0 || devDependencies.length > 0) {
      spinner.start("Installing dependencies...");

      try {
        await installDependencies(dependencies, devDependencies, cwd);
        spinner.succeed("Dependencies installed successfully");
      } catch (error) {
        spinner.fail("Failed to install dependencies");
        console.error(chalk.red(`Error: ${error}`));
        console.log(
          chalk.yellow("You may need to install dependencies manually:"),
        );

        if (dependencies.length > 0) {
          console.log(chalk.cyan(`  npm install ${dependencies.join(" ")}`));
        }

        if (devDependencies.length > 0) {
          console.log(
            chalk.cyan(`  npm install -D ${devDependencies.join(" ")}`),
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
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join("");

    console.log(
      chalk.cyan(
        `\nimport { ${hookFunctionName} } from "./hooks/${path.basename(hookFiles[0]?.path || "")}"`,
      ),
    );

    console.log();
    console.log(chalk.green("🎉 Installation completed successfully!"));
    console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
    console.log(chalk.gray("Happy coding! 🚀"));
    console.log();
  } catch (error) {
    spinner.fail(`Failed to install ${hookName}`);

    if (error instanceof Error && error.message.includes("not found")) {
      console.error(chalk.red(`Hook '${hookName}' not found in the registry.`));
      console.log();

      try {
        const searchSpinner = ora("Searching for similar hooks...").start();
        const registry = await fetchRegistryIndex();
        const allHooks = registry.items || [];
        searchSpinner.stop();

        const similarHooks = findSimilarHooks(hookName, allHooks, 5);

        if (similarHooks.length > 0) {
          console.log(chalk.yellow("Did you mean one of these?"));
          console.log();
          similarHooks.forEach((hook: any, index: number) => {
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
          console.log(
            chalk.gray(
              `Install with: npx ${CLI_CONFIG.packageName} add <hook-name>`,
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

      console.log(chalk.gray("Available options:"));
      console.log(chalk.cyan("  • Check the spelling of the hook name"));
      console.log(
        chalk.cyan(
          "  • Use camelCase (e.g., useBattery) or kebab-case format (e.g., use-battery)",
        ),
      );
      console.log(chalk.cyan("  • See all available hooks:"));
      console.log(chalk.cyan(`    npx ${CLI_CONFIG.packageName} list`));
      console.log();
      console.log(chalk.gray("Or visit the registry:"));
      console.log(chalk.cyan(`${CLI_CONFIG.registryUrl}/docs/hooks`));

      console.log();
      console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
      console.log(chalk.gray("Happy coding! 🚀"));
      console.log();
    } else {
      console.error(chalk.red(`Error: ${error}`));

      console.log();
      console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
      console.log(chalk.gray("Happy coding! 🚀"));
      console.log();
    }
    process.exit(1);
  }
}
