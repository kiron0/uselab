import os from "node:os";
import path from "node:path";
import fs from "fs-extra";
import { createInterface } from "node:readline/promises";
import spawn from "cross-spawn";
import {
  assertWithin,
  inspectPath,
  readJson,
  validateSourceName,
  writeAtomic,
} from "./files";
import { parseHook } from "./registry";
export {
  fetchRegistryIndex,
  fetchRegistryItem,
  fetchHookFromUrl,
} from "./registry";

import { CLI_CONFIG } from "./config";
import {
  Config,
  InstallOptions,
  HookSummary,
  RegistryFileLanguage,
  RegistryItem,
  RegistryItemFile,
  RegistryItemFileVariant,
} from "./types";

const IGNORE_SCAN_DIRS = new Set([
  ".git",
  ".next",
  ".turbo",
  "build",
  "coverage",
  "dist",
  "node_modules",
  ".yarn",
  ".pnpm-store",
  ".cache",
  "out",
]);

export async function getConfig(cwd: string): Promise<Config> {
  const file = path.join(cwd, CLI_CONFIG.name + ".json");
  if (!(await inspectPath(cwd, file))) return {};
  const config = await readJson(file);
  if (
    !config ||
    typeof config !== "object" ||
    Array.isArray(config) ||
    ("hooks" in config &&
      (typeof config.hooks !== "string" || !config.hooks.trim()))
  ) {
    throw new Error("Invalid uselab.json configuration");
  }
  return config as Config;
}

export async function saveConfig(config: Config, cwd: string): Promise<void> {
  const file = path.join(cwd, CLI_CONFIG.name + ".json");
  await writeAtomic(
    cwd,
    file,
    JSON.stringify(config, null, 2) + "\n",
    Boolean(await inspectPath(cwd, file)),
  );
}

export async function getHooksDir(
  cwd: string,
  override?: string,
  config?: Config,
): Promise<string> {
  const configured = override ?? (config ?? (await getConfig(cwd))).hooks;
  const target = path.resolve(
    cwd,
    configured ??
      ((await fs.pathExists(path.join(cwd, "src"))) ? "src/hooks" : "hooks"),
  );
  const relative = assertWithin(cwd, target, "hooks directory");
  if (
    relative
      .split(path.sep)
      .some(
        (part) =>
          part.startsWith(".") ||
          /^node_modules$/i.test(part) ||
          /[\p{Cc}\p{Cf}]/u.test(part),
      )
  ) {
    throw new Error("Invalid hooks directory");
  }
  await inspectPath(cwd, target, true);
  return target;
}

export async function fileExists(filePath: string): Promise<boolean> {
  return fs.pathExists(filePath);
}

export async function promptForConfirmation(message: string): Promise<boolean> {
  if (!process.stdin.isTTY)
    throw new Error(
      "Confirmation required. Use --yes to approve changes in non-interactive mode.",
    );
  const prompt = createInterface({
    input: process.stdin,
    output: process.stderr,
  });
  const controller = new AbortController();
  prompt.once("SIGINT", () => controller.abort());
  prompt.once("close", () => controller.abort());
  try {
    const answer = await prompt.question(message + " [y/N] ", {
      signal: controller.signal,
    });
    return /^y(es)?$/i.test(answer.trim());
  } finally {
    prompt.close();
  }
}

export function validateHookName(hookName: string): boolean {
  const camelCaseRegex = /^[a-z][a-zA-Z0-9]*$/;
  const kebabCaseRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

  return (
    hookName.length <= 128 &&
    (camelCaseRegex.test(hookName) || kebabCaseRegex.test(hookName))
  );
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
  const requestedPath = (targetPath ?? filePath).replace(/\\/g, "/");
  validateSourceName(requestedPath, "hook target path");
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
  const resolvedPath = path.resolve(hooksRoot, normalizedPath);
  assertWithin(hooksRoot, resolvedPath, "hook target path");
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

export function detectHookSource(hook: string): "url" | "local" | "registry" {
  if (/^(?:https?:|[a-z][a-z0-9+.-]*:\/\/)/i.test(hook.trim())) return "url";
  if (
    /^\.{1,2}[\\/]/.test(hook) ||
    path.isAbsolute(hook) ||
    hook.startsWith("~") ||
    hook.endsWith(".json")
  )
    return "local";
  return "registry";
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

    return parseHook(await readJson(resolvedPath));
  } catch (error: unknown) {
    if (error instanceof SyntaxError) {
      throw new Error(`Invalid JSON in hook file: ${error.message}`);
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to read hook from local path: ${message}`);
  }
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
    const currentPath = pending.pop()!;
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
      const packageJson = await readManifest(cwd);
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

// Keep one row. With free initial skips this finds the closest substring
// without running a new distance calculation at every possible offset.
function calculateSimilarity(
  query: string,
  text: string,
  partial = false,
): number {
  const row = Array.from({ length: query.length + 1 }, (_, i) => i);
  let best = query.length;
  for (let j = 1; j <= text.length; j++) {
    let diagonal = row[0];
    row[0] = partial ? 0 : j;
    for (let i = 1; i <= query.length; i++) {
      const previous = row[i];
      row[i] =
        query[i - 1] === text[j - 1]
          ? diagonal
          : 1 + Math.min(previous, row[i - 1], diagonal);
      diagonal = previous;
    }
    best = Math.min(best, row[query.length]);
  }
  return partial
    ? 1 - best / query.length
    : 1 - row[query.length] / Math.max(query.length, text.length);
}

export function findSimilarHooks(
  searchTerm: string,
  allHooks: HookSummary[],
  maxResults: number = 5,
): HookSummary[] {
  if (!searchTerm || searchTerm.length > 128) return [];
  const normalizedSearch = searchTerm.toLowerCase();
  const searchWithoutPrefix = normalizedSearch.startsWith("use-")
    ? normalizedSearch.substring(4)
    : normalizedSearch;
  const results: Array<{ hook: HookSummary; score: number }> = [];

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
      let bestSimilarity = calculateSimilarity(
        searchWithoutPrefix,
        hookWithoutPrefix,
      );
      for (const part of hookPartsWithoutUse) {
        if (
          part === hookWithoutPrefix &&
          part.length === searchWithoutPrefix.length
        )
          continue;
        if (
          part.includes(searchWithoutPrefix) ||
          searchWithoutPrefix.includes(part)
        ) {
          const ratio =
            Math.min(part.length, searchWithoutPrefix.length) /
            Math.max(part.length, searchWithoutPrefix.length);
          bestSimilarity = Math.max(bestSimilarity, 0.7 + ratio * 0.3);
        } else {
          bestSimilarity = Math.max(
            bestSimilarity,
            calculateSimilarity(
              searchWithoutPrefix,
              part,
              part.length > searchWithoutPrefix.length,
            ),
          );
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

// Only registry package names with optional tags or simple version ranges.
// Do not pass paths, tarballs, aliases, URLs or options to package managers.
export function validatePackageSpec(spec: string) {
  if (
    spec.length > 256 ||
    !/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(?:@(?:[a-z][a-z0-9._-]*|\*|[~^]?\d[\da-zA-Z.+-]*))?$/.test(
      spec,
    ) ||
    /\.(?:tgz|tar|tar\.gz)$/i.test(spec) ||
    /^(?:node_modules|favicon\.ico|__proto__|constructor|prototype)(?:@|$)/.test(
      spec,
    )
  ) {
    throw new Error(
      "Invalid package specifier. Use a registry package name and optional version.",
    );
  }
}

export async function installDependencies(
  dependencies: string[],
  devDependencies: string[],
  cwd: string,
  packageManager?: string,
  signal?: AbortSignal,
): Promise<void> {
  if (!dependencies.length && !devDependencies.length) return;
  const manager = packageManager || (await getPackageManager(cwd));
  if (!["npm", "pnpm", "bun", "yarn"].includes(manager))
    throw new Error("Unsupported package manager");
  for (const spec of [...dependencies, ...devDependencies])
    validatePackageSpec(spec);
  const flags = ["--ignore-scripts"];
  if (manager === "yarn") {
    // Yarn Classic and modern Yarn have different flags.
    const lock = path.join(cwd, "yarn.lock");
    if (
      (await fs.pathExists(path.join(cwd, ".yarnrc.yml"))) ||
      ((await inspectPath(cwd, lock)) &&
        (await fs.readFile(lock, "utf8")).includes("__metadata:")) ||
      ((await fs.pathExists(path.join(cwd, "package.json"))) &&
        /^yarn@(?:[2-9]|\d{2,})\./.test(
          (await readManifest(cwd)).packageManager ?? "",
        ))
    ) {
      flags[0] = "--mode=skip-build";
    }
  }
  if (manager === "npm") flags.push("--no-audit");
  if (dependencies.length)
    await runCommand(manager, ["add", ...flags, ...dependencies], cwd, signal);
  if (devDependencies.length)
    await runCommand(
      manager,
      ["add", "-D", ...flags, ...devDependencies],
      cwd,
      signal,
    );
}

export async function getPackageManager(cwd: string): Promise<string> {
  const manifest = path.join(cwd, "package.json");
  if (await inspectPath(cwd, manifest)) {
    const data = await readManifest(cwd);
    if (typeof data.packageManager === "string") {
      const declared = /^(npm|yarn|pnpm|bun)@/.exec(data.packageManager);
      if (declared) return declared[1];
    }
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

  return manager;
}

async function runCommand(
  command: string,
  args: string[],
  cwd: string,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: "inherit",
      shell: false,
      env: {
        ...process.env,
        npm_config_ignore_scripts: "true",
        YARN_ENABLE_SCRIPTS: "false",
      },
    });
    const stop = () => child.kill();
    signal?.addEventListener("abort", stop, { once: true });
    child.once("close", (code) => {
      signal?.removeEventListener("abort", stop);
      if (code === 0) resolve();
      else reject(new Error(command + " failed with exit code " + code));
    });
    child.once("error", reject);
  });
}

export async function readManifest(cwd: string) {
  const file = path.join(cwd, "package.json");
  if (!(await inspectPath(cwd, file)))
    throw new Error(
      "No package.json found. Run this command in a project directory.",
    );
  const data = await readJson(file);
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("Invalid package.json");
  return data as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    packageManager?: string;
  };
}

export async function hasNextDependency(cwd: string): Promise<boolean> {
  const manifest = await readManifest(cwd);
  return !!(manifest.dependencies?.next || manifest.devDependencies?.next);
}

export function removeUseClientDirective(content: string): string {
  return content.replace(
    /^\uFEFF?[ \t]*(["'])use client\1[ \t]*;?[ \t]*(?:\r?\n|$)(?:[ \t]*\r?\n)*/,
    "",
  );
}
