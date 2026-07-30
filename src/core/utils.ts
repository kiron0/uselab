import chalk from "chalk";
import fs from "fs-extra";
import inquirer from "inquirer";
import os from "os";
import path from "path";

import { CLI_CONFIG } from "./config";
import {
  Config,
  InstallOptions,
  Registry,
  RegistryFileLanguage,
  RegistryItem,
  RegistryItemFile,
  RegistryItemFileVariant,
} from "./types";

const registryIndexCacheState: {
  data: Registry | null;
  promise: Promise<Registry> | null;
} = { data: null, promise: null };

const packageManagerCache = new Map<string, string>();
const NETWORK_TIMEOUT = 30_000;
const IGNORE_SCAN_DIRS = new Set([
  ".git",
  ".next",
  ".turbo",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out",
]);

export async function getConfig(cwd: string): Promise<Config> {
  const configPath = path.join(cwd, `${CLI_CONFIG.name}.json`);

  if (await fs.pathExists(configPath)) {
    const config = await fs.readJson(configPath);
    return config;
  }

  return {};
}

export async function saveConfig(config: Config, cwd: string): Promise<void> {
  const configPath = path.join(cwd, `${CLI_CONFIG.name}.json`);
  await fs.writeJson(configPath, config, { spaces: 2 });
}

export async function getHooksDir(cwd: string): Promise<string> {
  const config = await getConfig(cwd);

  if (config.hooks) {
    return path.resolve(cwd, config.hooks);
  }

  const srcDir = path.join(cwd, "src");
  if (await fs.pathExists(srcDir)) {
    return path.join(srcDir, "hooks");
  }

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
  const camelCaseRegex = /^[a-z][a-zA-Z0-9]*$/;
  const kebabCaseRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  return camelCaseRegex.test(hookName) || kebabCaseRegex.test(hookName);
}

export function formatHookName(hookName: string): string {
  return hookName
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/[\s_]+/g, "-")
    .toLowerCase();
}

function expandHomePath(filePath: string): string {
  if (filePath === "~") {
    return os.homedir();
  }

  if (filePath.startsWith("~/")) {
    return path.join(os.homedir(), filePath.slice(2));
  }

  return filePath;
}

export function resolveHookInstallPath(
  hooksDir: string,
  filePath: string,
  targetPath?: string,
): string {
  const hooksRoot = path.resolve(hooksDir);
  const requestedPath = (targetPath || filePath).replace(/\\/g, "/");
  const normalizedPath = targetPath
    ? requestedPath
        .replace(/^\.\/+/, "")
        .replace(/^src\/hooks\//, "")
        .replace(/^hooks\//, "")
    : requestedPath
        .replace(/^\.\/+/, "")
        .replace(/^registry\/hooks\//, "")
        .replace(/^registry\//, "")
        .replace(/^src\/hooks\//, "")
        .replace(/^hooks\//, "");
  const fallbackPath = path.basename(filePath);
  const resolvedPath = path.resolve(hooksRoot, normalizedPath || fallbackPath);

  if (
    resolvedPath !== hooksRoot &&
    !resolvedPath.startsWith(`${hooksRoot}${path.sep}`)
  ) {
    throw new Error(
      `Invalid hook target path: ${targetPath || filePath}. Paths must stay within ${hooksRoot}.`,
    );
  }

  return resolvedPath;
}

export function getImportPathFromProjectRoot(
  cwd: string,
  filePath: string,
): string {
  const relativePath = path.relative(cwd, filePath);
  const withoutExtension = relativePath.slice(
    0,
    relativePath.length - path.extname(relativePath).length,
  );
  const normalizedPath = withoutExtension.replace(/\\/g, "/");

  return normalizedPath.startsWith(".")
    ? normalizedPath
    : `./${normalizedPath}`;
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), NETWORK_TIMEOUT);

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
      throw new Error(`Request timeout after ${NETWORK_TIMEOUT}ms`);
    }

    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchJson(url: string): Promise<Response> {
  const response = await fetchWithTimeout(url);

  if (!response.ok) {
    throw new Error(`Failed to fetch: HTTP ${response.status}`);
  }

  return response;
}

export function detectHookSource(hook: string): "url" | "local" | "registry" {
  try {
    const url = new URL(hook);
    if (url.protocol === "http:" || url.protocol === "https:") {
      return "url";
    }
  } catch {}

  if (
    hook.startsWith("./") ||
    hook.startsWith("../") ||
    hook.startsWith("/") ||
    hook.startsWith("~")
  ) {
    return "local";
  }

  return "registry";
}

export async function fetchHookFromUrl(url: string): Promise<RegistryItem> {
  try {
    const response = await fetchWithTimeout(url);

    if (!response.ok) {
      throw new Error(`Failed to fetch hook from URL: HTTP ${response.status}`);
    }

    return (await response.json()) as RegistryItem;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to fetch hook from URL: ${message}`);
  }
}

export async function readHookFromLocalPath(
  filePath: string,
  cwd: string = process.cwd(),
): Promise<RegistryItem> {
  try {
    const resolvedPath = path.resolve(cwd, expandHomePath(filePath));

    if (!(await fileExists(resolvedPath))) {
      throw new Error(`Hook file not found: ${resolvedPath}`);
    }

    const content = await readFile(resolvedPath);
    return JSON.parse(content) as RegistryItem;
  } catch (error: unknown) {
    if (error instanceof SyntaxError) {
      throw new Error(`Invalid JSON in hook file: ${error.message}`);
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read hook from local path: ${message}`);
  }
}

export async function fetchRegistryItem(
  hookName: string,
): Promise<RegistryItem> {
  try {
    const url = `${CLI_CONFIG.registryUrl}/k/hooks/${hookName}.json`;
    const response = await fetchJson(url);

    return (await response.json()) as RegistryItem;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to fetch hook '${hookName}': ${message}`);
  }
}

export async function fetchRegistryIndex(): Promise<Registry> {
  if (registryIndexCacheState.data) {
    return registryIndexCacheState.data;
  }

  if (registryIndexCacheState.promise) {
    return registryIndexCacheState.promise;
  }

  registryIndexCacheState.promise = (async () => {
    try {
      const url = `${CLI_CONFIG.registryUrl}/k/index.json`;
      const response = await fetchJson(url);

      const json = (await response.json()) as Registry;
      registryIndexCacheState.data = json;
      return json;
    } catch (error: unknown) {
      registryIndexCacheState.data = null;
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to fetch registry index: ${message}`);
    } finally {
      registryIndexCacheState.promise = null;
    }
  })();

  return registryIndexCacheState.promise;
}

async function hasAnyFile(cwd: string, fileNames: string[]): Promise<boolean> {
  for (const fileName of fileNames) {
    if (await fs.pathExists(path.join(cwd, fileName))) {
      return true;
    }
  }

  return false;
}

async function detectSourceLanguage(
  cwd: string,
): Promise<RegistryFileLanguage | null> {
  const pending = [cwd];
  let foundJavaScript = false;

  while (pending.length > 0) {
    const currentPath = pending.shift() as string;

    if (!(await fs.pathExists(currentPath))) {
      continue;
    }

    const stat = await fs.stat(currentPath);

    if (stat.isFile()) {
      const fileName = path.basename(currentPath);

      if (
        fileName.endsWith(".ts") ||
        fileName.endsWith(".tsx") ||
        fileName.endsWith(".mts") ||
        fileName.endsWith(".cts") ||
        fileName.endsWith(".d.ts")
      ) {
        return "ts";
      }

      if (
        fileName.endsWith(".js") ||
        fileName.endsWith(".jsx") ||
        fileName.endsWith(".mjs") ||
        fileName.endsWith(".cjs")
      ) {
        foundJavaScript = true;
      }

      continue;
    }

    const entries = await fs.readdir(currentPath, { withFileTypes: true });

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (IGNORE_SCAN_DIRS.has(entry.name)) {
          continue;
        }

        pending.push(path.join(currentPath, entry.name));
      } else if (entry.isFile()) {
        const fileName = entry.name;

        if (
          fileName.endsWith(".ts") ||
          fileName.endsWith(".tsx") ||
          fileName.endsWith(".mts") ||
          fileName.endsWith(".cts") ||
          fileName.endsWith(".d.ts")
        ) {
          return "ts";
        }

        if (
          fileName.endsWith(".js") ||
          fileName.endsWith(".jsx") ||
          fileName.endsWith(".mjs") ||
          fileName.endsWith(".cjs")
        ) {
          foundJavaScript = true;
        }
      }
    }
  }

  return foundJavaScript ? "js" : null;
}

export async function detectProjectLanguage(
  cwd: string,
): Promise<RegistryFileLanguage> {
  if (await fs.pathExists(path.join(cwd, "tsconfig.json"))) {
    return "ts";
  }

  if (
    await hasAnyFile(cwd, [
      "tsconfig.app.json",
      "tsconfig.base.json",
      "tsconfig.src.json",
    ])
  ) {
    return "ts";
  }

  if (await fs.pathExists(path.join(cwd, "jsconfig.json"))) {
    return "js";
  }

  const sourceLanguage = await detectSourceLanguage(cwd);

  if (sourceLanguage) {
    return sourceLanguage;
  }

  const packageJsonPath = path.join(cwd, "package.json");

  if (await fs.pathExists(packageJsonPath)) {
    try {
      const packageJson = await fs.readJson(packageJsonPath);
      const allDependencies = {
        ...packageJson.dependencies,
        ...packageJson.devDependencies,
      };

      if ("typescript" in allDependencies) {
        return "ts";
      }
    } catch {}
  }

  return "js";
}

export async function resolveInstallLanguage(
  options: Pick<InstallOptions, "lang">,
  cwd: string,
): Promise<RegistryFileLanguage> {
  if (options.lang) {
    return options.lang;
  }

  return detectProjectLanguage(cwd);
}

export function hasLanguageVariants(file: RegistryItemFile): file is Extract<
  RegistryItemFile,
  {
    variants: {
      ts: RegistryItemFileVariant;
      js: RegistryItemFileVariant;
    };
  }
> {
  return "variants" in file;
}

export interface ResolvedRegistryItemFile {
  path: string;
  content?: string;
  type: RegistryItemFile["type"];
  target?: string;
}

export function normalizeRegistryFileForLanguage(
  file: RegistryItemFile,
  lang: RegistryFileLanguage,
): ResolvedRegistryItemFile {
  if (!hasLanguageVariants(file)) {
    return {
      path: file.path,
      content: file.content,
      type: file.type,
      target: file.target,
    };
  }

  const variant: RegistryItemFileVariant = file.variants[lang];

  return {
    path: variant.path,
    content: variant.content,
    type: file.type,
    target: variant.target,
  };
}

function levenshteinDistance(str1: string, str2: string): number {
  const m = str1.length;
  const n = str2.length;
  const dp: number[][] = [];

  for (let i = 0; i <= m; i++) {
    dp[i] = [i];
  }
  for (let j = 0; j <= n; j++) {
    dp[0][j] = j;
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (str1[i - 1] === str2[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = Math.min(
          dp[i - 1][j] + 1,
          dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + 1,
        );
      }
    }
  }

  return dp[m][n];
}

function calculateSimilarity(str1: string, str2: string): number {
  const maxLen = Math.max(str1.length, str2.length);
  if (maxLen === 0) return 1;
  const distance = levenshteinDistance(str1, str2);
  return 1 - distance / maxLen;
}

function isSubstringMatch(searchTerm: string, hookName: string): boolean {
  const hookParts = hookName.split("-");
  const searchLower = searchTerm.toLowerCase();

  for (const part of hookParts) {
    if (part.includes(searchLower) || searchLower.includes(part)) {
      return true;
    }
    if (part.length >= searchLower.length - 2) {
      for (let i = 0; i <= part.length - searchLower.length + 2; i++) {
        const substring = part.substring(i, i + searchLower.length + 2);
        const similarity = calculateSimilarity(searchLower, substring);
        if (similarity > 0.6) {
          return true;
        }
      }
    }
  }

  return false;
}

export function findSimilarHooks(
  searchTerm: string,
  allHooks: RegistryItem[],
  maxResults: number = 5,
): RegistryItem[] {
  const normalizedSearch = searchTerm.toLowerCase();
  const searchWithoutPrefix = normalizedSearch.startsWith("use-")
    ? normalizedSearch.substring(4)
    : normalizedSearch;
  const results: Array<{ hook: RegistryItem; score: number }> = [];

  for (const hook of allHooks) {
    const hookName = (hook.name || "").toLowerCase();
    const hookWithoutPrefix = hookName.startsWith("use-")
      ? hookName.substring(4)
      : hookName;
    const hookParts = hookName.split("-");
    const hookPartsWithoutUse = hookParts.filter((p: string) => p !== "use");
    let score = 0;

    if (hookName === normalizedSearch) {
      score = 1000;
    } else if (hookWithoutPrefix === searchWithoutPrefix) {
      score = 900;
    } else if (hookName.startsWith(normalizedSearch)) {
      score = 500 + (normalizedSearch.length / hookName.length) * 100;
    } else if (hookWithoutPrefix.startsWith(searchWithoutPrefix)) {
      score =
        450 + (searchWithoutPrefix.length / hookWithoutPrefix.length) * 100;
    } else if (hookName.includes(normalizedSearch)) {
      score = 400 + (normalizedSearch.length / hookName.length) * 50;
    } else if (hookWithoutPrefix.includes(searchWithoutPrefix)) {
      score =
        350 + (searchWithoutPrefix.length / hookWithoutPrefix.length) * 50;
    } else {
      let bestSimilarity = 0;
      let bestPartMatch = "";

      const fullSimilarity = calculateSimilarity(
        searchWithoutPrefix,
        hookWithoutPrefix,
      );
      bestSimilarity = Math.max(bestSimilarity, fullSimilarity);

      for (const part of hookPartsWithoutUse) {
        const partSimilarity = calculateSimilarity(searchWithoutPrefix, part);
        if (partSimilarity > bestSimilarity) {
          bestSimilarity = partSimilarity;
          bestPartMatch = part;
        }

        if (
          part.includes(searchWithoutPrefix) ||
          searchWithoutPrefix.includes(part)
        ) {
          const matchRatio =
            Math.min(part.length, searchWithoutPrefix.length) /
            Math.max(part.length, searchWithoutPrefix.length);
          const substringScore = 0.7 + matchRatio * 0.3;
          if (substringScore > bestSimilarity) {
            bestSimilarity = substringScore;
            bestPartMatch = part;
          }
        }

        if (part.length >= searchWithoutPrefix.length - 3) {
          for (
            let i = 0;
            i <= part.length - searchWithoutPrefix.length + 3;
            i++
          ) {
            const substring = part.substring(
              i,
              Math.min(i + searchWithoutPrefix.length + 3, part.length),
            );
            const substringSimilarity = calculateSimilarity(
              searchWithoutPrefix,
              substring,
            );
            if (substringSimilarity > bestSimilarity) {
              bestSimilarity = substringSimilarity;
              bestPartMatch = part;
            }
          }
        }
      }

      if (bestSimilarity > 0.3) {
        if (bestSimilarity > 0.8) {
          score = 400 + bestSimilarity * 200;
        } else if (bestSimilarity > 0.6) {
          score = 250 + bestSimilarity * 150;
        } else {
          score = 100 + bestSimilarity * 150;
        }
      }
    }

    if (score > 0) {
      results.push({ hook, score });
    }
  }

  return results
    .sort((a, b) => b.score - a.score)
    .slice(0, maxResults)
    .map((item) => item.hook);
}

export async function installDependencies(
  dependencies: string[],
  devDependencies: string[],
  cwd: string,
  packageManager?: string,
): Promise<void> {
  if (dependencies.length === 0 && devDependencies.length === 0) {
    return;
  }

  const manager = packageManager || (await getPackageManager(cwd));
  const packageSpecs = [...dependencies, ...devDependencies];

  for (const packageSpec of packageSpecs) {
    if (
      packageSpec.startsWith("-") ||
      packageSpec.includes("\0") ||
      /[\r\n]/.test(packageSpec)
    ) {
      throw new Error(
        `Invalid package specifier: ${JSON.stringify(packageSpec)}`,
      );
    }
  }

  if (dependencies.length > 0) {
    await runCommand(manager, ["add", ...dependencies], cwd);
  }

  if (devDependencies.length > 0) {
    await runCommand(manager, ["add", "-D", ...devDependencies], cwd);
  }
}

export async function getPackageManager(cwd: string): Promise<string> {
  if (packageManagerCache.has(cwd)) {
    return packageManagerCache.get(cwd) as string;
  }

  let manager = "npm";

  if (await fs.pathExists(path.join(cwd, "package-lock.json"))) {
    manager = "npm";
  } else if (await fs.pathExists(path.join(cwd, "yarn.lock"))) {
    manager = "yarn";
  } else if (await fs.pathExists(path.join(cwd, "pnpm-lock.yaml"))) {
    manager = "pnpm";
  } else if (
    (await fs.pathExists(path.join(cwd, "bun.lock"))) ||
    (await fs.pathExists(path.join(cwd, "bun.lockb")))
  ) {
    manager = "bun";
  }

  packageManagerCache.set(cwd, manager);
  return manager;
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
      shell: false,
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
