import chalk from "chalk";
import path from "path";
import { once } from "node:events";
import { diagnostic } from "./diagnostics";

import { CLI_CONFIG } from "../core/config";
import {
  AddCommandOptions,
  BuildCommandOptions,
  InitCommandOptions,
  ListCommandOptions,
  RegistryFileLanguage,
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
  let lang = resolveRequestedInstallLanguage(options);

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
    console.log(chalk.cyan(`${CLI_CONFIG.websiteUrl}/docs/hooks`));

    console.log();
    console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
    console.log(chalk.gray("Happy coding! 🚀"));
    console.log();
    return;
  }

  const { installHook } = await import("../core/install");
  if (!lang && hooks.length > 1) {
    const { detectProjectLanguage, readManifest } =
      await import("../core/utils");
    const cwd = options.cwd || process.cwd();
    await readManifest(cwd);
    lang = await detectProjectLanguage(cwd);
  }
  const install = (hook: string) =>
    installHook({
      hook,
      yes: options.yes,
      overwrite: options.overwrite,
      cwd: options.cwd,
      path: options.path,
      lang,
    });
  if (hooks.length === 1) return install(hooks[0]);

  let failures = 0;
  for (const [i, hook] of hooks.entries()) {
    const label = /^[a-z0-9-]+$/i.test(hook) ? hook : "hook " + (i + 1);
    console.log(
      chalk.blue("[" + (i + 1) + "/" + hooks.length + "] Installing " + label),
    );
    try {
      await install(hook);
    } catch (error) {
      if (
        error instanceof Error &&
        ("exitCode" in error || error.name === "AbortError")
      )
        throw error;
      failures++;
      console.error(
        chalk.red(
          "Failed to install " +
            label +
            ": " +
            diagnostic(
              error instanceof Error ? error.message : "Unknown error",
            ),
        ),
      );
    }
  }
  console.log(
    chalk.green("Successfully installed: " + (hooks.length - failures)),
  );
  if (failures) {
    console.error(chalk.yellow("Failed: " + failures));
    process.exitCode = 1;
  }
}

export async function handleInitCommand(
  options: InitCommandOptions,
): Promise<void> {
  const { getConfig, saveConfig, getHooksDir, readManifest } =
    await import("../core/utils");
  const cwd = path.resolve(options.cwd || process.cwd());
  await readManifest(cwd);
  const config = await getConfig(cwd);
  const hooksDir = await getHooksDir(cwd, undefined, config);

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
  options: ViewCommandOptions,
): Promise<void> {
  const { fetchRegistryItem, formatHookName, validateHookName } =
    await import("../core/utils");
  let json = "";
  let streamed = false;

  if (!hooks || hooks.length === 0) {
    if (options.format === "json") return console.log("[]");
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
    if (!validateHookName(hookName)) {
      console.error(chalk.red("Invalid hook name"));
      process.exitCode = 1;
      continue;
    }
    try {
      const hookData = await fetchRegistryItem(hookName);
      if (options.format === "json") {
        if (hooks.length === 1) json = JSON.stringify(hookData, null, 2);
        else {
          json +=
            (streamed || json ? ",\n" : "[\n") +
            JSON.stringify(hookData, null, 2);
          // Avoid retaining every source variant in a large multi-hook view.
          if (json.length >= 256 * 1024) {
            if (!process.stdout.write(json))
              await once(process.stdout, "drain");
            streamed = true;
            json = "";
          }
        }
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
          const lines = previewFile.content.split(/\r?\n/, 21);
          lines.slice(0, 20).forEach((line) => {
            console.log(
              "  " +
                line
                  .slice(0, 1000)
                  .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) =>
                    c === "\t" ? c : "�",
                  ) +
                (line.length > 1000 ? "…" : ""),
            );
          });
          if (lines.length > 20) {
            console.log(chalk.gray("  ... (more lines omitted)"));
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
        chalk.red(`Failed to fetch hook '${hookName}': ${diagnostic(message)}`),
      );
      process.exitCode = 1;
    }
  }

  if (options.format === "json") {
    if (hooks.length > 1 && (streamed || json)) json += "\n]";
    console.log(json || "[]");
    return;
  }

  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
}

function pageNumber(value: string | number, name: string, minimum: number) {
  const n = Number(value);
  if (!/^\d+$/.test(String(value)) || !Number.isSafeInteger(n) || n < minimum)
    throw new Error(
      "Invalid --" + name + ". Expected an integer of at least " + minimum,
    );
  return n;
}

async function showHooks(options: ListCommandOptions, search: boolean) {
  const { fetchRegistryIndex, findSimilarHooks } =
    await import("../core/utils");
  const limit = pageNumber(options.limit ?? 100, "limit", 1);
  const offset = pageNumber(options.offset ?? 0, "offset", 0);
  const query = options.query?.trim().toLowerCase();
  const { items } = await fetchRegistryIndex();
  let results = query
    ? items.filter((item) =>
        [item.name, item.title, item.description].some((text) =>
          text?.toLowerCase().includes(query),
        ),
      )
    : [...items];
  if (query && !results.length) results = findSimilarHooks(query, items, 10);
  else results.sort((a, b) => a.name.localeCompare(b.name));

  const page = options.skipLimit
    ? results
    : results.slice(offset, offset + limit);
  if (options.format === "json") {
    console.log(
      JSON.stringify(
        page.map(({ name, title, description }) => ({
          name,
          title,
          description,
        })),
        null,
        2,
      ),
    );
    return;
  }
  console.log(
    chalk.blue(
      search ? "🔍 Searching UseKit Hooks" : "📚 Available UseKit Hooks",
    ),
  );
  if (!page.length) {
    console.log(chalk.yellow("No hooks found on this page."));
    return;
  }
  console.log(
    chalk.green(
      "Found " + results.length + (results.length === 1 ? " hook" : " hooks"),
    ),
  );
  if (!options.skipLimit && (offset || page.length < results.length)) {
    console.log(
      chalk.gray(
        "Showing " +
          (offset + 1) +
          "-" +
          (offset + page.length) +
          " of " +
          results.length,
      ),
    );
  }
  for (const item of page) {
    console.log(chalk.cyan("  • " + item.name));
    if (item.title && item.title !== item.name)
      console.log(chalk.gray("    " + item.title));
    if (item.description) console.log(chalk.gray("    " + item.description));
  }
  if (!options.skipLimit && offset + limit < results.length) {
    console.log(
      chalk.gray(
        "More results available. Use --offset " +
          (offset + limit) +
          " --limit " +
          limit,
      ),
    );
  }
  console.log(
    chalk.cyan(
      "Install a hook with npx " + CLI_CONFIG.packageName + " add <hook-name>",
    ),
  );
}

export function handleListCommand(options: ListCommandOptions) {
  return showHooks(options, false);
}

export function handleSearchCommand(options: SearchCommandOptions) {
  return showHooks(options, true);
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
