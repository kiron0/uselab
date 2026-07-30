import chalk from "chalk";
import path from "path";

import { CLI_CONFIG } from "../core/config";
import {
  AddCommandOptions,
  BuildCommandOptions,
  InitCommandOptions,
  ListCommandOptions,
  RegistryFileLanguage,
  RegistryItem,
  RegistryItemFile,
  SearchCommandOptions,
  ViewCommandOptions,
} from "../core/types";

function resolveRequestedInstallLanguage(
  options: AddCommandOptions,
): RegistryFileLanguage | undefined {
  if (options.js && options.ts) {
    throw new Error("Cannot use --js and --ts together.");
  }

  if (options.js) {
    return "js";
  }

  if (options.ts) {
    return "ts";
  }

  return undefined;
}

function formatViewFileLabel(file: RegistryItemFile): string[] {
  if ("variants" in file) {
    return [`${file.variants.ts.path} [ts]`, `${file.variants.js.path} [js]`];
  }

  return [file.path];
}

function getMainPreviewFile(
  files: RegistryItemFile[],
):
  { path: string; content?: string; lang: "ts" | "js" | "legacy" } | undefined {
  for (const file of files) {
    if ("variants" in file && file.variants.ts.content) {
      return {
        path: file.variants.ts.path,
        content: file.variants.ts.content,
        lang: "ts",
      };
    }
  }

  for (const file of files) {
    if ("variants" in file && file.variants.js.content) {
      return {
        path: file.variants.js.path,
        content: file.variants.js.content,
        lang: "js",
      };
    }
  }

  for (const file of files) {
    if ("path" in file) {
      return {
        path: file.path,
        content: file.content,
        lang: "legacy",
      };
    }
  }

  return undefined;
}

export async function handleAddCommand(
  hooks: string[],
  options: AddCommandOptions,
): Promise<void> {
  const { installHook } = await import("../core/install");
  const lang = resolveRequestedInstallLanguage(options);

  if (!hooks || hooks.length === 0) {
    console.log(chalk.blue("📚 UseKit Hook Installer"));
    console.log();
    console.log(chalk.gray("Usage:"));
    console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} add <hook-name>`));
    console.log();
    console.log(chalk.gray("Examples:"));
    console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} add use-counter`));
    console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} add use-toggle`));
    console.log(
      chalk.cyan(`  npx ${CLI_CONFIG.packageName} add use-counter use-toggle`),
    );
    console.log(
      chalk.cyan(
        `  npx ${CLI_CONFIG.packageName} add https://example.com/hook.json`,
      ),
    );
    console.log(
      chalk.cyan(
        `  npx ${CLI_CONFIG.packageName} add ./local-hooks/use-custom.json`,
      ),
    );
    console.log();
    console.log(chalk.gray("See all available hooks:"));
    console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} list`));
    console.log();
    console.log(chalk.gray("Or visit the registry:"));
    console.log(chalk.cyan(`${CLI_CONFIG.registryUrl}/docs/hooks`));

    console.log();
    console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
    console.log(chalk.gray("Happy coding! 🚀"));
    console.log();
    return;
  }

  if (hooks.length > 1) {
    console.log(chalk.blue(`📦 Installing ${hooks.length} hooks...`));
    console.log();

    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < hooks.length; i++) {
      const hook = hooks[i];
      console.log(
        chalk.blue(`[${i + 1}/${hooks.length}] Installing ${hook}...`),
      );
      try {
        await installHook({
          hook,
          yes: options.yes,
          overwrite: options.overwrite,
          cwd: options.cwd,
          path: options.path,
          lang,
        });
        successCount++;
        console.log();
      } catch (error) {
        failCount++;
        console.error(chalk.red(`Failed to install ${hook}: ${error}`));
        console.log();
      }
    }

    console.log(chalk.green(`✅ Successfully installed: ${successCount}`));
    if (failCount > 0) {
      console.log(chalk.yellow(`⚠️  Failed: ${failCount}`));
      process.exitCode = 1;
    }
    console.log();
  } else {
    await installHook({
      hook: hooks[0],
      yes: options.yes,
      overwrite: options.overwrite,
      cwd: options.cwd,
      path: options.path,
      lang,
    });
  }
}

export async function handleInitCommand(
  options: InitCommandOptions & { cwd?: string },
): Promise<void> {
  const { getConfig, saveConfig, getHooksDir } = await import("../core/utils");
  const cwd = options.cwd || process.cwd();

  const { fileExists } = await import("../core/utils");
  const packageJsonPath = path.join(cwd, "package.json");

  if (!(await fileExists(packageJsonPath))) {
    console.error(
      chalk.red(
        "No package.json found. Please run this command in a project directory containing package.json.",
      ),
    );
    process.exit(1);
  }

  const hooksDir = await getHooksDir(cwd);
  const config = await getConfig(cwd);

  if (config.hooks) {
    console.log(
      chalk.yellow(
        `${CLI_CONFIG.name} is already initialized in this project.`,
      ),
    );
    console.log(chalk.gray(`Hooks directory: ${hooksDir}`));

    console.log();
    console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
    console.log(chalk.gray("Happy coding! 🚀"));
    console.log();
    return;
  }

  config.hooks = path.relative(cwd, hooksDir);
  await saveConfig(config, cwd);

  console.log(chalk.green(`✅ ${CLI_CONFIG.name} initialized successfully!`));
  console.log(chalk.gray(`Hooks directory: ${hooksDir}`));
  console.log(
    chalk.gray(
      `You can now use 'npx ${CLI_CONFIG.packageName} add <hook-name>' to install hooks.`,
    ),
  );

  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
}

export async function handleViewCommand(
  hooks: string[],
  options: ViewCommandOptions & { format?: string },
): Promise<void> {
  const { fetchRegistryItem, formatHookName } = await import("../core/utils");
  const jsonResults: unknown[] = [];

  if (!hooks || hooks.length === 0) {
    console.log(chalk.blue("📖 View Hook Details"));
    console.log();
    console.log(chalk.gray("Usage:"));
    console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} view <hook-name>`));
    console.log();
    console.log(chalk.gray("Examples:"));
    console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} view use-counter`));
    console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} view use-toggle`));
    console.log();
    console.log(chalk.gray("To see all available hooks run:"));
    console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} list`));
    console.log();
    return;
  }

  for (const rawHookName of hooks) {
    const hookName = formatHookName(rawHookName);
    try {
      const hookData = await fetchRegistryItem(hookName);
      jsonResults.push(hookData);

      if (options.format === "json") {
        continue;
      }

      console.log();
      console.log(
        chalk.bold.cyan(`📦 ${hookData.title || hookData.name || hookName}`),
      );
      if (hookData.name && hookData.title && hookData.title !== hookData.name) {
        console.log(chalk.gray(`   Name: ${hookData.name}`));
      }
      if (hookData.description) {
        console.log(chalk.gray(`   ${hookData.description}`));
      }
      console.log();

      if (hookData.dependencies && hookData.dependencies.length > 0) {
        console.log(
          chalk.yellow(`  Dependencies: ${hookData.dependencies.join(", ")}`),
        );
      }

      if (hookData.devDependencies && hookData.devDependencies.length > 0) {
        console.log(
          chalk.yellow(
            `  Dev Dependencies: ${hookData.devDependencies.join(", ")}`,
          ),
        );
      }

      if (
        hookData.registryDependencies &&
        hookData.registryDependencies.length > 0
      ) {
        console.log(
          chalk.yellow(
            `  Registry Dependencies: ${hookData.registryDependencies.join(", ")}`,
          ),
        );
      }

      if (hookData.files && hookData.files.length > 0) {
        console.log(chalk.gray("  Files:"));
        hookData.files.forEach((file) => {
          const labels = formatViewFileLabel(file);
          labels.forEach((label) => {
            console.log(chalk.gray(`    - ${label}`));
          });
        });

        const previewFile = getMainPreviewFile(hookData.files);
        if (previewFile && previewFile.content) {
          const previewLabel =
            previewFile.lang === "legacy"
              ? previewFile.path
              : `${previewFile.path} [${previewFile.lang}]`;

          console.log();
          console.log(chalk.gray(`  Code Preview (${previewLabel}):`));
          console.log(chalk.gray("  " + "─".repeat(50)));
          const lines = previewFile.content.split("\n").slice(0, 20);
          lines.forEach((line) => {
            console.log(`  ${line}`);
          });
          if (previewFile.content.split("\n").length > 20) {
            console.log(
              chalk.gray(
                `  ... (${previewFile.content.split("\n").length - 20} more lines)`,
              ),
            );
          }
          console.log(chalk.gray("  " + "─".repeat(50)));
        }
      }

      console.log();
      console.log(chalk.gray("Install this hook with:"));
      console.log(
        chalk.cyan(
          `  npx ${CLI_CONFIG.packageName} add ${hookData.name || hookName}`,
        ),
      );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(
        chalk.red(`Failed to fetch hook '${hookName}': ${message}`),
      );
      process.exitCode = 1;
    }
  }

  if (options.format === "json") {
    if (jsonResults.length > 0) {
      console.log(
        JSON.stringify(
          jsonResults.length === 1 ? jsonResults[0] : jsonResults,
          null,
          2,
        ),
      );
    }
    return;
  }

  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
}

export async function handleListCommand(
  options: ListCommandOptions & {
    query?: string;
    skipLimit?: boolean;
    offset?: string | number;
    limit?: string | number;
    format?: string;
  },
): Promise<void> {
  const { fetchRegistryIndex, findSimilarHooks } =
    await import("../core/utils");

  console.log(chalk.blue("📚 Available UseKit Hooks"));
  if (options.query) {
    console.log(chalk.gray(`Filter: "${options.query}"`));
  }
  console.log(chalk.gray("Fetching hooks from registry..."));

  const registry = await fetchRegistryIndex();
  const allHooks = registry.items || [];

  if (allHooks.length === 0) {
    console.log(chalk.yellow("No hooks found in registry."));
    return;
  }

  let filteredHooks = allHooks;

  if (options.query) {
    const query = options.query.toLowerCase();
    filteredHooks = allHooks.filter((hook: RegistryItem) => {
      const name = (hook.name || "").toLowerCase();
      const title = (hook.title || "").toLowerCase();
      const description = (hook.description || "").toLowerCase();

      return (
        name.includes(query) ||
        title.includes(query) ||
        description.includes(query)
      );
    });

    if (filteredHooks.length === 0) {
      filteredHooks = findSimilarHooks(options.query, allHooks, 10);
    }
  }

  filteredHooks.sort((a: RegistryItem, b: RegistryItem) =>
    a.name.localeCompare(b.name),
  );

  const totalResults = filteredHooks.length;
  let paginatedHooks: RegistryItem[];

  if (options.skipLimit) {
    paginatedHooks = filteredHooks;
  } else {
    const limit = parseInt(String(options.limit ?? 100), 10) || 100;
    const offset = parseInt(String(options.offset ?? 0), 10) || 0;
    paginatedHooks = filteredHooks.slice(offset, offset + limit);
  }

  if (paginatedHooks.length === 0) {
    console.log(chalk.yellow("No hooks found matching your filter."));
    if (options.query) {
      console.log();
      console.log(chalk.gray("Try:"));
      console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} list`));
      console.log(chalk.gray("  to see all available hooks"));
    }
    return;
  }

  if (options.format === "json") {
    const simplifiedHooks = paginatedHooks.map((hook: RegistryItem) => ({
      name: hook.name,
      title: hook.title,
      description: hook.description,
    }));
    console.log(JSON.stringify(simplifiedHooks, null, 2));
    return;
  }

  console.log(
    chalk.green(
      `Found ${totalResults} hook${totalResults !== 1 ? "s" : ""}${options.query ? ` matching "${options.query}"` : ""}`,
    ),
  );
  if (!options.skipLimit) {
    const limit = parseInt(String(options.limit ?? 100), 10) || 100;
    const offset = parseInt(String(options.offset ?? 0), 10) || 0;
    if (totalResults > limit) {
      console.log(
        chalk.gray(
          `Showing ${offset + 1}-${Math.min(offset + limit, totalResults)} of ${totalResults}`,
        ),
      );
    }
  }
  console.log();

  paginatedHooks.forEach((hook: RegistryItem) => {
    const title = hook.title || hook.name;
    const description = hook.description || "No description available";

    console.log(chalk.cyan(`  • ${hook.name}`));
    console.log(chalk.gray(`    ${title}`));
    if (description && description !== title) {
      console.log(chalk.gray(`    ${description}`));
    }
    console.log();
  });

  if (!options.skipLimit) {
    const limit = parseInt(String(options.limit ?? 100), 10) || 100;
    const offset = parseInt(String(options.offset ?? 0), 10) || 0;
    if (totalResults > offset + limit) {
      console.log(
        chalk.gray("More results available. Use --offset to see more:"),
      );
      console.log(
        chalk.cyan(
          `  npx ${CLI_CONFIG.packageName} list${options.query ? ` -q "${options.query}"` : ""} --offset ${offset + limit} --limit ${limit}`,
        ),
      );
      console.log();
    }
  }

  console.log(chalk.gray("Install a hook with:"));
  console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} add <hook-name>`));
  console.log();
  console.log(chalk.gray("Or visit the registry:"));
  console.log(chalk.cyan(`${CLI_CONFIG.registryUrl}/docs/hooks`));

  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
}

export async function handleSearchCommand(
  options: SearchCommandOptions & {
    query?: string;
    skipLimit?: boolean;
    offset?: string | number;
    limit?: string | number;
  },
): Promise<void> {
  const { fetchRegistryIndex, findSimilarHooks } =
    await import("../core/utils");

  console.log(chalk.blue("🔍 Searching UseKit Hooks"));
  if (options.query) {
    console.log(chalk.gray(`Query: "${options.query}"`));
  }
  console.log(chalk.gray("Fetching hooks from registry..."));

  const registry = await fetchRegistryIndex();
  const allHooks = registry.items || [];

  if (allHooks.length === 0) {
    console.log(chalk.yellow("No hooks found in registry."));
    return;
  }

  let filteredHooks = allHooks;

  if (options.query) {
    const query = options.query.toLowerCase();
    filteredHooks = allHooks.filter((hook: RegistryItem) => {
      const name = (hook.name || "").toLowerCase();
      const title = (hook.title || "").toLowerCase();
      const description = (hook.description || "").toLowerCase();

      return (
        name.includes(query) ||
        title.includes(query) ||
        description.includes(query)
      );
    });

    if (filteredHooks.length === 0) {
      filteredHooks = findSimilarHooks(options.query, allHooks, 10);
    }
  }

  filteredHooks.sort((a: RegistryItem, b: RegistryItem) =>
    a.name.localeCompare(b.name),
  );

  const totalResults = filteredHooks.length;
  let paginatedHooks: RegistryItem[];

  if (options.skipLimit) {
    paginatedHooks = filteredHooks;
  } else {
    const limit = parseInt(String(options.limit ?? 100), 10) || 100;
    const offset = parseInt(String(options.offset ?? 0), 10) || 0;
    paginatedHooks = filteredHooks.slice(offset, offset + limit);
  }

  if (paginatedHooks.length === 0) {
    console.log(chalk.yellow("No hooks found matching your search."));
    if (options.query) {
      console.log();
      console.log(chalk.gray("Try:"));
      console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} list`));
      console.log(chalk.gray("  to see all available hooks"));
    }
    return;
  }

  console.log(
    chalk.green(
      `Found ${totalResults} hook${totalResults !== 1 ? "s" : ""}${options.query ? ` matching "${options.query}"` : ""}`,
    ),
  );
  if (!options.skipLimit) {
    const limit = parseInt(String(options.limit ?? 100), 10) || 100;
    const offset = parseInt(String(options.offset ?? 0), 10) || 0;
    if (totalResults > limit) {
      console.log(
        chalk.gray(
          `Showing ${offset + 1}-${Math.min(offset + limit, totalResults)} of ${totalResults}`,
        ),
      );
    }
  }
  console.log();

  paginatedHooks.forEach((hook: RegistryItem) => {
    const title = hook.title || hook.name;
    const description = hook.description || "No description available";

    console.log(chalk.cyan(`  • ${hook.name}`));
    console.log(chalk.gray(`    ${title}`));
    if (description && description !== title) {
      console.log(chalk.gray(`    ${description}`));
    }
    console.log();
  });

  if (!options.skipLimit) {
    const limit = parseInt(String(options.limit ?? 100), 10) || 100;
    const offset = parseInt(String(options.offset ?? 0), 10) || 0;
    if (totalResults > offset + limit) {
      console.log(
        chalk.gray("More results available. Use --offset to see more:"),
      );
      console.log(
        chalk.cyan(
          `  npx ${CLI_CONFIG.packageName} search${options.query ? ` -q "${options.query}"` : ""} --offset ${offset + limit} --limit ${limit}`,
        ),
      );
      console.log();
    }
  }

  console.log(chalk.gray("Install a hook with:"));
  console.log(chalk.cyan(`  npx ${CLI_CONFIG.packageName} add <hook-name>`));
  console.log();
  console.log(chalk.gray("Or visit the registry:"));
  console.log(chalk.cyan(`${CLI_CONFIG.registryUrl}/docs/hooks`));

  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
}

export async function handleBuildCommand(
  options: BuildCommandOptions,
): Promise<void> {
  const { buildRegistry } = await import("../core/build");

  await buildRegistry({
    registry: options.registry || "",
    output: options.output || "",
    cwd: options.cwd,
  });

  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
}
