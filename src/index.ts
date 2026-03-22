#!/usr/bin/env node
import chalk from "chalk";
import { Command } from "commander";

import { CLI_CONFIG } from "./config";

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
  .argument("[hooks...]", "The name(s) of the hook(s) to add")
  .option("-y, --yes", "Skip confirmation prompts")
  .option("--overwrite", "Overwrite existing files")
  .option("-c, --cwd <path>", "Working directory", process.cwd())
  .option(
    "-p, --path <path>",
    "Custom installation path (overrides hooks config)",
  )
  .addHelpText(
    "after",
    `
Usage:
  ${CLI_CONFIG.name} add [options] [hooks...]

Arguments:
  hooks              Hook name(s), URL(s), or local path(s) (space-separated)
                     - Registry names: use-counter useToggle (kebab-case or camelCase)
                     - URLs: https://example.com/hook.json
                     - Local paths: ./hooks/use-custom.json ../shared/use-utils.json

Options:
  -y, --yes          Skip confirmation prompts (default: false)
                     Note: Implies --overwrite when files exist
  --overwrite        Overwrite existing hook files if they already exist (default: false)
  -c, --cwd <path>   Working directory for resolving package.json and hooks dir (default: current directory)
  -p, --path <path>  Custom installation path (overrides hooks config)

Examples:
  ${CLI_CONFIG.name} add use-counter
  ${CLI_CONFIG.name} add useToggle
  ${CLI_CONFIG.name} add use-network-status
  ${CLI_CONFIG.name} add use-counter use-toggle use-network-status
  ${CLI_CONFIG.name} add use-counter --path src/custom/hooks
  ${CLI_CONFIG.name} add https://example.com/hooks/use-custom.json
  ${CLI_CONFIG.name} add ./local-hooks/use-custom.json

Notes:
  - URLs and local paths must point to valid JSON files matching the registry hook format
  - Multiple hooks are installed sequentially with progress tracking
`,
  )
  .action(async (hooks: string[], options: any) => {
    try {
      const { handleAddCommand } = await import("./commands");
      await handleAddCommand(hooks, options);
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
Usage:
  ${CLI_CONFIG.name} init [options]

Options:
  -c, --cwd <path>  Working directory used to locate package.json and write config (default: current directory)

Examples:
  ${CLI_CONFIG.name} init
  ${CLI_CONFIG.name} init --cwd /path/to/project

Behavior:
  - Creates/updates ${CLI_CONFIG.name}.json with hooks directory path
  - Determines hooks directory automatically:
    - Uses src/hooks/ if src directory exists
    - Uses hooks/ in project root otherwise
  - Exits with error if no package.json found in working directory
`,
  )
  .action(async (options: any) => {
    try {
      const { handleInitCommand } = await import("./commands");
      await handleInitCommand(options);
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
  .command("view")
  .description("View hook details before installing")
  .argument("[hooks...]", "The name(s) of the hook(s) to view")
  .option("--format <format>", "Output format (code, json)", "code")
  .addHelpText(
    "after",
    `
Usage:
  ${CLI_CONFIG.name} view [options] [hooks...]

Arguments:
  hooks              Hook name(s) to view (space-separated)

Options:
  --format <format>  Output format: code or json (default: code)

Examples:
  ${CLI_CONFIG.name} view use-network-status
  ${CLI_CONFIG.name} view use-counter use-toggle
  ${CLI_CONFIG.name} view use-network-status --format json

Behavior:
  - Fetches hook details from registry
  - Displays hook code, dependencies, description, and file structure
  - Preview before committing to install
`,
  )
  .action(async (hooks: string[], options: any) => {
    try {
      const { handleViewCommand } = await import("./commands");
      await handleViewCommand(hooks, options);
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
  .option("-q, --query <query>", "Filter hooks by query string")
  .option("-l, --limit <number>", "Maximum number of results to show", "100")
  .option(
    "-o, --offset <number>",
    "Number of results to skip (pagination)",
    "0",
  )
  .option("--skip-limit", "Ignore pagination and show all results")
  .option("--format <format>", "Output format (table, json)", "table")
  .addHelpText(
    "after",
    `
Usage:
  ${CLI_CONFIG.name} list [options]

Options:
  -q, --query <query>   Filter hooks by query (searches in name, title, description)
  -l, --limit <number>  Maximum number of results to show (default: 100)
  -o, --offset <number> Number of results to skip for pagination (default: 0)
  --skip-limit          Ignore pagination and show all results
  --format <format>     Output format: table or json (default: table)

Examples:
  ${CLI_CONFIG.name} list
  ${CLI_CONFIG.name} list --query network
  ${CLI_CONFIG.name} list --limit 20
  ${CLI_CONFIG.name} list --query network --limit 10 --offset 10
  ${CLI_CONFIG.name} list --format json

Behavior:
  - Fetches registry index from ${CLI_CONFIG.registryUrl}
  - Filters hooks by query (if provided)
  - Supports pagination with limit and offset
  - Prints hook name, title, and description when available
`,
  )
  .action(async (options: any) => {
    try {
      const { handleListCommand } = await import("./commands");
      await handleListCommand(options);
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
  .command("search")
  .description("Search for hooks in the registry")
  .argument("[query]", "Search query string")
  .option("-q, --query <query>", "Search query string")
  .option("-l, --limit <number>", "Maximum number of results", "100")
  .option("-o, --offset <number>", "Number of results to skip", "0")
  .option("--skip-limit", "Ignore pagination and show all results")
  .addHelpText(
    "after",
    `
Usage:
  ${CLI_CONFIG.name} search [options]

Options:
  -q, --query <query>   Search query string (searches in name, title, description)
  -l, --limit <number>  Maximum number of results to display (default: 100)
  -o, --offset <number> Number of results to skip for pagination (default: 0)
  --skip-limit          Ignore pagination and show all results

Examples:
  ${CLI_CONFIG.name} search
  ${CLI_CONFIG.name} search network
  ${CLI_CONFIG.name} search -q "state management"
  ${CLI_CONFIG.name} search --limit 10
  ${CLI_CONFIG.name} search --query network --limit 20 --offset 10

Behavior:
  - Fetches registry index from ${CLI_CONFIG.registryUrl}
  - Filters hooks by query (if provided)
  - Supports pagination with limit and offset
  - Shows hook name, title, and description
`,
  )
  .action(async (query: string | undefined, options: any) => {
    try {
      const { handleSearchCommand } = await import("./commands");
      await handleSearchCommand({
        ...options,
        query: options.query || query,
      });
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
      const { handleBuildCommand } = await import("./commands");
      await handleBuildCommand(options);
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
