import chalk from "chalk";
import fs from "fs-extra";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { inspectPath, MAX_FILE_BYTES, readBytes, writeAtomic } from "./files";
import {
  fetchHookFromUrl,
  fetchRegistryItem,
  fetchRegistryIndex,
  RegistryError,
} from "./registry";
import type {
  InstallOptions,
  RegistryItem,
  RegistryFileLanguage,
} from "./types";
import {
  detectHookSource,
  findSimilarHooks,
  formatHookName,
  getHooksDir,
  getImportPathFromProjectRoot,
  getPackageManager,
  hasNextDependency,
  installDependencies,
  normalizeRegistryFileForLanguage,
  promptForConfirmation,
  readHookFromLocalPath,
  removeUseClientDirective,
  resolveHookInstallPath,
  resolveInstallLanguage,
  validateHookName,
  validatePackageSpec,
} from "./utils";

async function loadRegistryHook(name: string) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetchRegistryItem(name);
    } catch (error) {
      if (!(error instanceof RegistryError)) throw error;
      if (error.status === 404) {
        const index = await fetchRegistryIndex().catch(() => null);
        const similar = findSimilarHooks(name, index?.items ?? []).map(
          (item) => item.name,
        );
        throw new Error(
          "Hook '" +
            name +
            "' not found." +
            (similar.length ? " Did you mean " + similar.join(", ") + "?" : ""),
          { cause: error },
        );
      }
      if (
        attempt >= 2 ||
        error.status === undefined ||
        (error.status !== 0 && error.status !== 429 && error.status < 500)
      )
        throw error;
      await delay(500 * 2 ** attempt);
    }
  }
}

async function loadHook(source: string, cwd: string) {
  switch (detectHookSource(source)) {
    case "url":
      return fetchHookFromUrl(source);
    case "local":
      return readHookFromLocalPath(source, cwd);
    case "registry": {
      const name = formatHookName(source);
      if (!validateHookName(name))
        throw new Error("Invalid hook name. Use kebab-case or camelCase.");
      return loadRegistryHook(name);
    }
  }
}

async function planInstall(
  root: RegistryItem,
  hooksDir: string,
  language: RegistryFileLanguage,
  next: boolean,
) {
  const visited = new Set([formatHookName(root.name)]);
  const pending: string[] = [];
  const files = new Map<string, string>();
  const packages = new Map<string, { spec: string; dev: boolean }>();
  let firstTarget: string | undefined;
  let bytes = 0;
  let warned = false;

  function addPackage(spec: string, dev: boolean) {
    validatePackageSpec(spec);
    const separator = spec.indexOf("@", 1);
    const name = separator < 0 ? spec : spec.slice(0, separator);
    const previous = packages.get(name);
    if (previous && previous.spec !== spec)
      throw new Error("Conflicting package specs for " + name);
    packages.set(name, { spec, dev: dev && (previous?.dev ?? true) });
    if (packages.size > 256) throw new Error("Too many package dependencies");
  }

  function visit(item: RegistryItem) {
    for (const spec of item.dependencies ?? []) addPackage(spec, false);
    for (const spec of item.devDependencies ?? []) addPackage(spec, true);
    if (!item.files?.length)
      throw new Error("No files provided for " + item.name);
    for (const original of item.files) {
      if (!warned && language === "js" && !("variants" in original)) {
        console.log(
          chalk.yellow(
            "Warning: Installing a legacy hook without a dedicated JS variant. Using the original file content as-is.",
          ),
        );
        warned = true;
      }
      const file = normalizeRegistryFileForLanguage(original, language);
      const target = resolveHookInstallPath(hooksDir, file.path, file.target);
      if (file.content === undefined)
        throw new Error("Missing file content for " + item.name);
      const size = Buffer.byteLength(file.content);
      bytes += size;
      if (
        size > MAX_FILE_BYTES ||
        bytes > 16 * MAX_FILE_BYTES ||
        (!files.has(target) && files.size >= 512)
      )
        throw new Error("Hook files exceed installation limits");
      const content = next
        ? file.content
        : removeUseClientDirective(file.content);
      if (files.has(target) && files.get(target) !== content)
        throw new Error("Conflicting hook target: " + target);
      files.set(target, content);
      firstTarget ??= target;
    }
    const dependencies = item.registryDependencies ?? [];
    for (let i = dependencies.length - 1; i >= 0; i--)
      pending.push(formatHookName(dependencies[i]));
  }
  // Keep only the selected variant alive while walking the dependency graph.
  visit(root);
  while (pending.length) {
    const name = pending.pop()!;
    if (visited.has(name)) continue;
    if (visited.size >= 64) throw new Error("Too many registry dependencies");
    visited.add(name);
    visit(await loadRegistryHook(name));
  }
  const specs = [...packages.values()];
  return {
    files,
    firstTarget,
    dependencies: specs.filter((p) => !p.dev).map((p) => p.spec),
    devDependencies: specs.filter((p) => p.dev).map((p) => p.spec),
  };
}

interface Backup {
  file: string;
  original?: Buffer;
  mode?: number;
  installed?: string;
}

async function snapshot(
  cwd: string,
  file: string,
  limit: number,
): Promise<Backup> {
  const stat = await inspectPath(cwd, file);
  if (!stat) return { file };
  if (stat.size > limit) throw new Error("File too large to back up: " + file);
  return {
    file,
    original: await readBytes(file, limit, stat),
    mode: stat.mode & 0o777,
  };
}

async function rollback(cwd: string, backups: Backup[]) {
  for (const { file, original, mode, installed } of backups.reverse()) {
    try {
      if (installed !== undefined) {
        const current = await snapshot(cwd, file, MAX_FILE_BYTES);
        if (!current.original?.equals(Buffer.from(installed))) {
          console.error(
            chalk.yellow("Skipped rollback of changed file: " + file),
          );
          continue;
        }
      }
      if (original !== undefined)
        await writeAtomic(cwd, file, original, true, mode);
      else if (await inspectPath(cwd, file)) await fs.unlink(file);
    } catch {
      console.error(
        chalk.red(
          "Rollback failed for " + file + ". Check this file manually.",
        ),
      );
    }
  }
}

export class Interrupted extends Error {
  constructor(readonly exitCode: number) {
    super("Installation interrupted");
  }
}

const lockfiles: Record<string, string[]> = {
  npm: ["package-lock.json", "npm-shrinkwrap.json"],
  yarn: ["yarn.lock"],
  pnpm: ["pnpm-lock.yaml"],
  bun: ["bun.lock", "bun.lockb"],
};

async function applyPlan(
  cwd: string,
  plan: Awaited<ReturnType<typeof planInstall>>,
  options: InstallOptions,
) {
  const changes: { backup: Backup; content: string }[] = [];
  let backupBytes = 0;
  for (const [file, content] of plan.files) {
    const backup = await snapshot(cwd, file, MAX_FILE_BYTES);
    if (backup.original?.equals(Buffer.from(content))) continue;
    backupBytes += backup.original?.length ?? 0;
    if (backupBytes > 16 * MAX_FILE_BYTES)
      throw new Error("Hook backups exceed installation limits");
    changes.push({ backup, content });
  }
  const existing = changes.filter(
    (change) => change.backup.original !== undefined,
  );
  const specs = [...plan.dependencies, ...plan.devDependencies];
  if (specs.length && process.env.USELAB_OFFLINE === "1") {
    throw new Error(
      "Cannot install package dependencies offline: " + specs.join(", "),
    );
  }
  if (existing.length && !options.overwrite) {
    console.log(chalk.yellow("Existing files would be overwritten:"));
    for (const { backup } of existing)
      console.log("  " + path.relative(cwd, backup.file));
    if (options.yes || !process.stdin.isTTY)
      throw new Error("Pass --overwrite to replace existing files.");
    if (!(await promptForConfirmation("Overwrite these files?")))
      throw new Error("Installation cancelled.");
  }
  if (specs.length) {
    console.log("Package dependencies: " + specs.join(", "));
    if (
      !options.yes &&
      !(await promptForConfirmation("Install these packages?"))
    )
      throw new Error("Installation cancelled.");
  }

  const controller = new AbortController();
  const { signal } = controller;
  const signals = { SIGINT: 130, SIGTERM: 143, SIGQUIT: 131 };
  const interrupt = (name: keyof typeof signals) =>
    controller.abort(new Interrupted(signals[name]));
  const undo: Backup[] = [];
  for (const name of Object.keys(signals)) process.on(name, interrupt);
  try {
    for (const { backup, content } of changes) {
      signal.throwIfAborted();
      if (backup.original) {
        const current = await snapshot(cwd, backup.file, MAX_FILE_BYTES);
        if (!current.original?.equals(backup.original))
          throw new Error("File changed during installation: " + backup.file);
      }
      await writeAtomic(
        cwd,
        backup.file,
        content,
        backup.original !== undefined,
      );
      undo.push({ ...backup, installed: content });
    }
    if (specs.length) {
      const manager = await getPackageManager(cwd);
      const metadata = await Promise.all(
        ["package.json", ...lockfiles[manager]].map((name) =>
          snapshot(cwd, path.join(cwd, name), 32 * MAX_FILE_BYTES),
        ),
      );
      signal.throwIfAborted();
      undo.push(...metadata);
      await installDependencies(
        plan.dependencies,
        plan.devDependencies,
        cwd,
        manager,
        signal,
      );
    }
    signal.throwIfAborted();
  } catch (error) {
    await rollback(cwd, undo);
    signal.throwIfAborted();
    throw error;
  } finally {
    for (const name of Object.keys(signals)) process.off(name, interrupt);
  }
  return changes.length;
}

export async function installHook(options: InstallOptions): Promise<void> {
  const cwd = path.resolve(options.cwd || process.cwd());
  const next = await hasNextDependency(cwd);
  const hooksDir = await getHooksDir(cwd, options.path);
  const item = await loadHook(options.hook, cwd);
  const language = await resolveInstallLanguage(options, cwd);
  const plan = await planInstall(item, hooksDir, language, next);
  const count = await applyPlan(cwd, plan, options);

  console.log(
    chalk.green(
      'Hook "' +
        item.name +
        '" installed successfully! (' +
        count +
        " files changed)",
    ),
  );
  console.log(chalk.gray("Files installed to: " + hooksDir));
  if (item.description) console.log(item.description);
  if (plan.firstTarget) {
    const name = item.name.replace(/-([a-z0-9])/g, (_, letter: string) =>
      letter.toUpperCase(),
    );
    const from = getImportPathFromProjectRoot(cwd, plan.firstTarget);
    console.log(
      chalk.cyan("import { " + name + " } from " + JSON.stringify(from)),
    );
  }
}
