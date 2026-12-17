import chalk from "chalk";
import { Command, CommanderError, Option } from "commander";

import { CLI_CONFIG } from "../core/config";
import { diagnostic } from "./diagnostics";

export function createProgram(): Command {
  const program = new Command().exitOverride().configureOutput({
    outputError: (message, write) =>
      write(diagnostic(message.trimEnd()) + "\n"),
  });

  program
    .name(CLI_CONFIG.name)
    .description(CLI_CONFIG.description)
    .version(CLI_CONFIG.version, "-v, --version", "output the current version");

  program
    .command("add")
    .description("Add a hook to your project")
    .argument("[hooks...]", "The name(s) of the hook(s) to add")
    .option(
      "-y, --yes",
      "Approve package installs (use --overwrite for existing files)",
    )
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
  - Accepts registry names, direct HTTPS URLs, and local JSON files
  - Detects TypeScript or JavaScript automatically
  - Use --ts or --js to override
`,
    )
    .action(async (hooks: string[], options: Record<string, unknown>) => {
      const { handleAddCommand } = await import("./commands");
      await handleAddCommand(hooks, options);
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
      const { handleInitCommand } = await import("./commands");
      await handleInitCommand(options);
    });

  program
    .command("view")
    .description("View hook details before installing")
    .argument("[hooks...]", "The name(s) of the hook(s) to view")
    .addOption(
      new Option("--format <format>", "Output format")
        .choices(["code", "json"])
        .default("code"),
    )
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
      const { handleViewCommand } = await import("./commands");
      await handleViewCommand(hooks, options);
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
    .addOption(
      new Option("--format <format>", "Output format")
        .choices(["table", "json"])
        .default("table"),
    )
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
      const { handleListCommand } = await import("./commands");
      await handleListCommand(options);
    });

  program
    .command("search")
    .description("Search for hooks in the registry")
    .argument("[query]", "Search query string")
    .addOption(
      new Option("--format <format>", "Output format")
        .choices(["table", "json"])
        .default("table"),
    )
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
        const { handleSearchCommand } = await import("./commands");
        await handleSearchCommand({
          ...options,
          query: (options.query as string | undefined) || query,
        });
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
      const { handleBuildCommand } = await import("./commands");
      await handleBuildCommand(options);
    });

  return program;
}

export async function runCLI(argv: string[] = process.argv): Promise<void> {
  try {
    await createProgram().parseAsync(argv);
  } catch (error) {
    if (error instanceof CommanderError) {
      process.exitCode = error.exitCode;
      return;
    }
    const message =
      error instanceof Error ? error.message : "Unexpected failure";
    console.error(chalk.red("Error: " + diagnostic(message)));
    process.exitCode =
      error instanceof Error &&
      "exitCode" in error &&
      typeof error.exitCode === "number"
        ? error.exitCode
        : 1;
  }
}
