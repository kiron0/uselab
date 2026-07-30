import chalk from "chalk";
import { Command } from "commander";

import { CLI_CONFIG } from "../core/config";

const gracefulShutdown = (_signal: string) => {
  console.log();
  console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
  console.log(chalk.gray("Happy coding! 🚀"));
  console.log();
  process.exit(0);
};

let processHandlersRegistered = false;

function registerProcessHandlers(): void {
  if (processHandlersRegistered) {
    return;
  }

  processHandlersRegistered = true;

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
}

export function createProgram(): Command {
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
    .option("--js", "Install the JavaScript variant when available")
    .option("--ts", "Install the TypeScript variant")
    .option("-c, --cwd <path>", "Working directory", process.cwd())
    .option(
      "-p, --path <path>",
      "Custom installation path (overrides hooks config)",
    )
    .addHelpText(
      "after",
      `
Examples:
  ${CLI_CONFIG.name} add use-counter
  ${CLI_CONFIG.name} add use-counter --js
  ${CLI_CONFIG.name} add use-counter --path src/custom/hooks
  ${CLI_CONFIG.name} add https://example.com/hooks/use-custom.json
  ${CLI_CONFIG.name} add ./local-hooks/use-custom.json

Notes:
  - Accepts registry names, URLs, and local JSON files
  - Detects TypeScript or JavaScript automatically
  - Use --ts or --js to override
`,
    )
    .action(async (hooks: string[], options: Record<string, unknown>) => {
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
Examples:
  ${CLI_CONFIG.name} init
  ${CLI_CONFIG.name} init --cwd /path/to/project

Creates or updates ${CLI_CONFIG.name}.json for the current project.
`,
    )
    .action(async (options: Record<string, unknown>) => {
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
Examples:
  ${CLI_CONFIG.name} view use-network-status
  ${CLI_CONFIG.name} view use-counter use-toggle
  ${CLI_CONFIG.name} view use-network-status --format json
`,
    )
    .action(async (hooks: string[], options: Record<string, unknown>) => {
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
Examples:
  ${CLI_CONFIG.name} list
  ${CLI_CONFIG.name} list --query network
  ${CLI_CONFIG.name} list --limit 20
  ${CLI_CONFIG.name} list --format json
`,
    )
    .action(async (options: Record<string, unknown>) => {
      try {
        const { handleListCommand } = await import("./commands");
        await handleListCommand(options);
      } catch (error) {
        console.error(chalk.red(`Error: ${error}`));
        console.log(
          chalk.gray("Visit the registry to see all available hooks:"),
        );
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
Examples:
  ${CLI_CONFIG.name} search
  ${CLI_CONFIG.name} search network
  ${CLI_CONFIG.name} search -q "state management"
`,
    )
    .action(
      async (query: string | undefined, options: Record<string, unknown>) => {
        try {
          const { handleSearchCommand } = await import("./commands");
          await handleSearchCommand({
            ...options,
            query: (options.query as string | undefined) || query,
          });
        } catch (error) {
          console.error(chalk.red(`Error: ${error}`));
          console.log(
            chalk.gray("Visit the registry to see all available hooks:"),
          );
          console.log(chalk.cyan(`${CLI_CONFIG.registryUrl}/docs/hooks`));

          console.log();
          console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
          console.log(chalk.gray("Happy coding! 🚀"));
          console.log();
          process.exit(1);
        }
      },
    );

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

Reads a registry file and writes built hook JSON files to the output directory.
`,
    )
    .action(async (options: Record<string, unknown>) => {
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

  return program;
}

export async function runCLI(argv: string[] = process.argv): Promise<void> {
  registerProcessHandlers();

  const program = createProgram();

  try {
    await program.parseAsync(argv);
  } catch (error: unknown) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      ((error as { code: string }).code === "commander.help" ||
        (error as { code: string }).code === "commander.helpDisplayed" ||
        (error as { code: string }).code === "commander.version")
    ) {
      process.exit(0);
    }
    const message = error instanceof Error ? error.message : String(error);
    console.error(chalk.red(`Error: ${message}`));

    console.log();
    console.log(chalk.blue(`✨ Thank you for using ${CLI_CONFIG.name}!`));
    console.log(chalk.gray("Happy coding! 🚀"));
    console.log();
    process.exit(1);
  }
}
