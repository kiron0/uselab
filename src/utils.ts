import chalk from "chalk";
import fs from "fs-extra";
import inquirer from "inquirer";
import path from "path";

import { CLI_CONFIG } from "./config";
import { Config } from "./types";

export interface InstallOptions {
  hook: string;
  yes?: boolean;
  overwrite?: boolean;
  cwd?: string;
}

export async function getConfig(cwd: string): Promise<Config> {
  const configPath = path.join(cwd, "uselab.json");

  if (await fs.pathExists(configPath)) {
    const config = await fs.readJson(configPath);
    return config;
  }

  return {};
}

export async function saveConfig(config: Config, cwd: string): Promise<void> {
  const configPath = path.join(cwd, "uselab.json");
  await fs.writeJson(configPath, config, { spaces: 2 });
}

export async function getHooksDir(cwd: string): Promise<string> {
  const config = await getConfig(cwd);

  if (config.hooksDir) {
    return path.resolve(cwd, config.hooksDir);
  }

  // Check if src directory exists
  const srcDir = path.join(cwd, "src");
  if (await fs.pathExists(srcDir)) {
    return path.join(srcDir, "hooks");
  }

  // Default to hooks directory in root
  return path.join(cwd, "hooks");
}

export async function ensureHooksDir(hooksDir: string): Promise<void> {
  await fs.ensureDir(hooksDir);
}

export async function fileExists(filePath: string): Promise<boolean> {
  return await fs.pathExists(filePath);
}

export async function readFile(filePath: string): Promise<string> {
  return await fs.readFile(filePath, "utf-8");
}

export async function writeFile(
  filePath: string,
  content: string,
): Promise<void> {
  await fs.ensureDir(path.dirname(filePath));
  await fs.writeFile(filePath, content, "utf-8");
}

export async function copyFile(src: string, dest: string): Promise<void> {
  await fs.ensureDir(path.dirname(dest));
  await fs.copy(src, dest);
}

export async function promptForOverwrite(filePath: string): Promise<boolean> {
  console.log(chalk.yellow(`File already exists: ${filePath}`));

  const { overwrite } = await inquirer.prompt([
    {
      type: "confirm",
      name: "overwrite",
      message: "Do you want to overwrite it?",
      default: false,
    },
  ]);

  return overwrite;
}

export async function promptForConfirmation(message: string): Promise<boolean> {
  const { confirm } = await inquirer.prompt([
    {
      type: "confirm",
      name: "confirm",
      message,
      default: true,
    },
  ]);

  return confirm;
}

export function validateHookName(hookName: string): boolean {
  // Accept both camelCase and kebab-case formats
  const camelCaseRegex = /^[a-z][a-zA-Z0-9]*$/;
  const kebabCaseRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  return camelCaseRegex.test(hookName) || kebabCaseRegex.test(hookName);
}

export function formatHookName(hookName: string): string {
  // Convert camelCase to kebab-case
  return hookName
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/[\s_]+/g, "-")
    .toLowerCase();
}

export async function fetchRegistryItem(hookName: string): Promise<any> {
  try {
    const response = await fetch(
      `${CLI_CONFIG.registryUrl}/k/hooks/${hookName}.json`,
    );

    if (!response.ok) {
      throw new Error(`Hook '${hookName}' not found in registry`);
    }

    return await response.json();
  } catch (error) {
    throw new Error(`Failed to fetch hook '${hookName}': ${error}`);
  }
}

export async function fetchRegistryIndex(): Promise<any> {
  try {
    const response = await fetch(`${CLI_CONFIG.registryUrl}/k/index.json`);

    if (!response.ok) {
      throw new Error(`Failed to fetch registry index`);
    }

    return await response.json();
  } catch (error) {
    throw new Error(`Failed to fetch registry index: ${error}`);
  }
}

export async function installDependencies(
  dependencies: string[],
  devDependencies: string[],
  cwd: string,
): Promise<void> {
  if (dependencies.length === 0 && devDependencies.length === 0) {
    return;
  }

  const packageManager = await getPackageManager(cwd);

  if (dependencies.length > 0) {
    await runCommand(packageManager, ["add", ...dependencies], cwd);
  }

  if (devDependencies.length > 0) {
    await runCommand(packageManager, ["add", "-D", ...devDependencies], cwd);
  }
}

export async function getPackageManager(cwd: string): Promise<string> {
  if (await fs.pathExists(path.join(cwd, "package-lock.json"))) {
    return "npm";
  }

  if (await fs.pathExists(path.join(cwd, "yarn.lock"))) {
    return "yarn";
  }

  if (await fs.pathExists(path.join(cwd, "pnpm-lock.yaml"))) {
    return "pnpm";
  }

  if (
    (await fs.pathExists(path.join(cwd, "bun.lock"))) ||
    (await fs.pathExists(path.join(cwd, "bun.lockb")))
  ) {
    return "bun";
  }

  return "npm";
}

export async function runCommand(
  command: string,
  args: string[],
  cwd: string,
): Promise<void> {
  const { spawn } = require("child_process");

  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: "inherit",
      shell: true,
    });

    child.on("close", (code: number) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Command failed with exit code ${code}`));
      }
    });

    child.on("error", (error: Error) => {
      reject(error);
    });
  });
}

export async function hasNextDependency(cwd: string): Promise<boolean> {
  const packageJsonPath = path.join(cwd, "package.json");

  if (!(await fileExists(packageJsonPath))) {
    return false;
  }

  try {
    const packageJson = await fs.readJson(packageJsonPath);
    const allDependencies = {
      ...packageJson.dependencies,
      ...packageJson.devDependencies,
    };

    return "next" in allDependencies;
  } catch (error) {
    return false;
  }
}

export function removeUseClientDirective(content: string): string {
  return content.replace(/^["']?use client["']?;?\s*\n?/gim, "");
}
