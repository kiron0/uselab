#!/usr/bin/env node
import chalk from "chalk";
import { Command } from "commander";

import { CLI_CONFIG } from "./config";
import { installHook } from "./install";

const gracefulShutdown = (signal: string) => {
  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
  process.exit(0);
};

process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGQUIT", () => gracefulShutdown("SIGQUIT"));

process.on("uncaughtException", (error) => {
  console.log();
  console.log(chalk.red("❌ An unexpected error occurred:"));
  console.log(chalk.gray(error.message));
  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
  process.exit(1);
});

process.on("unhandledRejection", (reason) => {
  console.log();
  console.log(chalk.red("❌ An unexpected error occurred:"));
  console.log(chalk.gray(String(reason)));
  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
  process.exit(1);
});

const program = new Command();

program
  .name(CLI_CONFIG.name)
  .description(CLI_CONFIG.description)
  .version(CLI_CONFIG.version, "-v, --version", "output the current version");

program
  .command("add")
  .description("Add a hook to your project")
  .argument("[hook]", "The name of the hook to add")
  .option("-y, --yes", "Skip confirmation prompts")
  .option("--overwrite", "Overwrite existing files")
  .option("-c, --cwd <path>", "Working directory", process.cwd())
  .addHelpText(
    "after",
    `
Examples:
  ${CLI_CONFIG.name} add use-counter
  ${CLI_CONFIG.name} add useToggle
  ${CLI_CONFIG.name} add use-network-status

Details:
  [hook]           Hook name; accepts kebab-case or camelCase (e.g., use-counter, use-toggle, use-network-status, useToggle, useCounter)
  -y, --yes        Skip confirmation prompts (non-interactive)
  --overwrite      Overwrite existing hook files if they already exist
  -c, --cwd <path> Working directory for resolving package.json and hooks dir (default: current cwd)
Note:
  -y implies overwrite when files exist (non-interactive)
`,
  )
  .action(async (hook: string | undefined, options: any) => {
    try {
      if (!hook) {
        console.log(chalk.blue("📚 UseKit Hook Installer"));
        console.log();
        console.log(chalk.gray("Usage:"));
        console.log(
          chalk.cyan(`  npx ${CLI_CONFIG.packageName} add <hook-name>`),
        );
        console.log();
        console.log(chalk.gray("Examples:"));
        console.log(
          chalk.cyan(`  npx ${CLI_CONFIG.packageName} add use-counter`),
        );
        console.log(
          chalk.cyan(`  npx ${CLI_CONFIG.packageName} add use-toggle`),
        );
        console.log(
          chalk.cyan(`  npx ${CLI_CONFIG.packageName} add use-network-status`),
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

      await installHook({
        hook,
        yes: options.yes,
        overwrite: options.overwrite,
        cwd: options.cwd,
      });
    } catch (error) {
      console.error(chalk.red(`Error: ${error}`));

      console.log();
      console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
      console.log(chalk.gray("Happy coding! 🚀"));
      console.log();
      process.exit(1);
    }
  });

program
  .command("init")
  .description(`Initialize ${CLI_CONFIG.name} configuration`)
  .option("-c, --cwd <path>", "Working directory", process.cwd())
  .addHelpText(
    "after",
    `
Examples:
  ${CLI_CONFIG.name} init
  ${CLI_CONFIG.name} init --cwd /path/to/project

Details:
  -c, --cwd <path> Working directory used to locate package.json and write config (default: current cwd)

Behavior:
  - Creates/updates ${CLI_CONFIG.name}.json with hooks directory path
  - Determines hooks directory (uses src/hooks if src exists, otherwise hooks/)
  - Exits if no package.json in cwd
`,
  )
  .action(async (options: any) => {
    try {
      const { getConfig, saveConfig, getHooksDir } = await import("./utils");
      const cwd = options.cwd;

      const { fileExists } = await import("./utils");
      const packageJsonPath = require("path").join(cwd, "package.json");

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

      if (config.hooksDir) {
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

      config.hooksDir = require("path").relative(cwd, hooksDir);
      await saveConfig(config, cwd);

      console.log(
        chalk.green(`✅ ${CLI_CONFIG.name} initialized successfully!`),
      );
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
    } catch (error) {
      console.error(chalk.red(`Error: ${error}`));

      console.log();
      console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
      console.log(chalk.gray("Happy coding! 🚀"));
      console.log();
      process.exit(1);
    }
  });

program
  .command("list")
  .description("List available hooks")
  .option("-c, --cwd <path>", "Working directory", process.cwd())
  .addHelpText(
    "after",
    `
Examples:
  ${CLI_CONFIG.name} list
  ${CLI_CONFIG.name} list --cwd /path/to/project

Details:
  -c, --cwd <path> Working directory (default: current cwd)

Behavior:
  - Fetches registry index from ${CLI_CONFIG.registryUrl}
  - Prints hook name, title, and description when available
`,
  )
  .action(async (options: any) => {
    try {
      const { fetchRegistryIndex } = await import("./utils");

      console.log(chalk.blue("📚 Available UseKit Hooks"));
      console.log(chalk.gray("Fetching hooks from registry..."));

      const registry = await fetchRegistryIndex();
      const hooks = registry.items || [];

      if (hooks.length === 0) {
        console.log(chalk.yellow("No hooks found in registry."));
        return;
      }

      console.log(chalk.green(`Found ${hooks.length} hooks in registry:`));
      console.log();

      const sortedHooks = hooks.sort((a: any, b: any) =>
        a.name.localeCompare(b.name),
      );

      sortedHooks.forEach((hook: any) => {
        const title = hook.title || hook.name;
        const description = hook.description || "No description available";

        console.log(chalk.cyan(`  • ${hook.name}`));
        console.log(chalk.gray(`    ${title}`));
        if (description && description !== title) {
          console.log(chalk.gray(`    ${description}`));
        }
        console.log();
      });

      console.log(chalk.gray("Install a hook with:"));
      console.log(
        chalk.cyan(`  npx ${CLI_CONFIG.packageName} add <hook-name>`),
      );
      console.log();
      console.log(chalk.gray("Or visit the registry:"));
      console.log(chalk.cyan(`${CLI_CONFIG.registryUrl}/docs/hooks`));

      console.log();
      console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
      console.log(chalk.gray("Happy coding! 🚀"));
      console.log();
    } catch (error) {
      console.error(chalk.red(`Error: ${error}`));
      console.log(chalk.gray("Visit the registry to see all available hooks:"));
      console.log(chalk.cyan(`${CLI_CONFIG.registryUrl}/docs/hooks`));

      console.log();
      console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
      console.log(chalk.gray("Happy coding! 🚀"));
      console.log();
      process.exit(1);
    }
  });

program
  .command("build")
  .description("Build registry files from a registry JSON file")
  .requiredOption("-r, --registry <path>", "Path to registry JSON file")
  .requiredOption("-o, --output <path>", "Output directory for built files")
  .option("-c, --cwd <path>", "Working directory", process.cwd())
  .addHelpText(
    "after",
    `
Examples:
  ${CLI_CONFIG.name} build --registry registry.json --output dist
  ${CLI_CONFIG.name} build --registry registry.json --output dist --cwd /path/to/project

Details:
  -r, --registry <path> Required: path to registry JSON input
  -o, --output <path>   Required: output directory for built hook JSON files
  -c, --cwd <path>      Optional working directory (default: current cwd)

Behavior:
  - Reads registry JSON, validates entries, and emits per-hook JSON files
  - Outputs to the specified directory, cleaning/overwriting if needed
`,
  )
  .action(async (options: any) => {
    try {
      const { buildRegistry } = await import("./build");

      await buildRegistry({
        registry: options.registry,
        output: options.output,
        cwd: options.cwd,
      });

      console.log();
      console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
      console.log(chalk.gray("Happy coding! 🚀"));
      console.log();
    } catch (error) {
      console.error(chalk.red(`Error: ${error}`));

      console.log();
      console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
      console.log(chalk.gray("Happy coding! 🚀"));
      console.log();
      process.exit(1);
    }
  });

program.on("command:*", () => {
  console.error(chalk.red(`Invalid command: ${program.args.join(" ")}`));
  console.log(chalk.yellow("See --help for a list of available commands."));

  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
  process.exit(1);
});

program.exitOverride();

try {
  program.parse();
} catch (error: any) {
  if (
    error.code === "commander.help" ||
    error.code === "commander.helpDisplayed" ||
    error.code === "commander.version"
  ) {
    process.exit(0);
  }
  console.error(chalk.red(`Error: ${error.message}`));

  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
  process.exit(1);
}
