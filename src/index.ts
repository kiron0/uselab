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
  .version(CLI_CONFIG.version);

program
  .command("add")
  .description("Add a hook to your project")
  .argument("[hook]", "The name of the hook to add")
  .option("-y, --yes", "Skip confirmation prompts")
  .option("--overwrite", "Overwrite existing files")
  .option("-c, --cwd <path>", "Working directory", process.cwd())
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
          chalk.cyan(`  npx ${CLI_CONFIG.packageName} add useCounter`),
        );
        console.log(
          chalk.cyan(`  npx ${CLI_CONFIG.packageName} add useToggle`),
        );
        console.log(
          chalk.cyan(`  npx ${CLI_CONFIG.packageName} add useNetworkStatus`),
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
  .action(async (options: any) => {
    try {
      const { getConfig, saveConfig, getHooksDir } = await import("./utils");
      const cwd = options.cwd;

      const { fileExists } = await import("./utils");
      const packageJsonPath = require("path").join(cwd, "package.json");

      if (!(await fileExists(packageJsonPath))) {
        console.error(
          chalk.red(
            "No package.json found. Please run this command in a Node.js project.",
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
  if (error.code === "commander.help") {
    process.exit(0);
  }
  console.error(chalk.red(`Error: ${error.message}`));

  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
  process.exit(1);
}
