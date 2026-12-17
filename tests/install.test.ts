import fs from "fs-extra";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchItem = vi.hoisted(() => vi.fn());
vi.mock("../src/core/registry", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core/registry")>()),
  fetchRegistryItem: fetchItem,
}));

const installDependenciesMock =
  vi.fn<
    (
      dependencies: string[],
      devDependencies: string[],
      cwd: string,
    ) => Promise<void>
  >();

vi.mock("../src/core/utils", async () => {
  const actual =
    await vi.importActual<typeof import("../src/core/utils")>(
      "../src/core/utils",
    );

  return {
    ...actual,
    installDependencies: installDependenciesMock,
  };
});

describe("installHook", () => {
  let tempDir: string;
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "uselab-install-"));
    installDependenciesMock.mockReset();
    fetchItem.mockReset();
    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    await fs.remove(tempDir);
  });

  function getConsoleOutput(spy: ReturnType<typeof vi.spyOn>): string {
    return spy.mock.calls.flat().map(String).join("\n");
  }

  it("writes registry files with empty content", async () => {
    const { installHook } = await import("../src/core/install");
    const hookDefinitionPath = path.join(tempDir, "fixture.json");

    await fs.writeJson(path.join(tempDir, "package.json"), {
      name: "fixture-project",
    });
    await fs.writeJson(hookDefinitionPath, {
      name: "use-empty",
      type: "registry:hook",
      files: [
        {
          path: "registry/use-empty.js",
          type: "registry:hook",
          content: "",
        },
      ],
    });

    await installHook({
      hook: "./fixture.json",
      cwd: tempDir,
      yes: true,
    });

    await expect(
      fs.readFile(path.join(tempDir, "hooks/use-empty.js"), "utf8"),
    ).resolves.toBe("");
  });

  it("rejects target directories symlinked outside the hooks directory", async () => {
    const { installHook } = await import("../src/core/install");
    const outsideDir = path.join(tempDir, "outside");

    await fs.writeJson(path.join(tempDir, "package.json"), {
      name: "fixture-project",
    });
    await fs.ensureDir(path.join(tempDir, "hooks"));
    await fs.ensureDir(outsideDir);
    await fs.symlink(outsideDir, path.join(tempDir, "hooks/linked"));
    await fs.writeJson(path.join(tempDir, "fixture.json"), {
      name: "use-escape",
      type: "registry:hook",
      files: [
        {
          path: "registry/use-escape.js",
          target: "hooks/linked/use-escape.js",
          type: "registry:hook",
          content: "export const escaped = true;\n",
        },
      ],
    });

    await expect(
      installHook({
        hook: "./fixture.json",
        cwd: tempDir,
        yes: true,
      }),
    ).rejects.toThrow("Refusing symbolic link");

    await expect(
      fs.pathExists(path.join(outsideDir, "use-escape.js")),
    ).resolves.toBe(false);
  });

  it("restores overwritten files when installation fails after writing", async () => {
    const { installHook } = await import("../src/core/install");
    const nestedHooksDir = path.join(tempDir, "src/hooks/nested");
    const existingHookPath = path.join(nestedHooksDir, "use-counter.ts");
    const hookDefinitionPath = path.join(tempDir, "fixtures/use-counter.json");
    const originalLink = fs.link.bind(fs);

    await fs.writeJson(path.join(tempDir, "package.json"), {
      name: "fixture-project",
      version: "1.0.0",
    });
    await fs.ensureDir(nestedHooksDir);
    await fs.writeFile(
      existingHookPath,
      "export const original = true;\n",
      "utf8",
    );
    await fs.ensureDir(path.dirname(hookDefinitionPath));
    await fs.writeJson(hookDefinitionPath, {
      name: "use-counter",
      type: "registry:hook",
      files: [
        {
          path: "registry/use-counter.ts",
          target: "hooks/nested/use-counter.ts",
          type: "registry:hook",
          content: 'export const replaced = "yes";\n',
        },
        {
          path: "registry/use-toggle.ts",
          target: "hooks/nested/use-toggle.ts",
          type: "registry:hook",
          content: 'export const toggle = "yes";\n',
        },
      ],
    });

    vi.spyOn(fs, "link").mockImplementation(async (src, dest) => {
      if (String(dest).endsWith(`${path.sep}use-toggle.ts`)) {
        throw new Error("disk failure");
      }

      return originalLink(src, dest);
    });

    await expect(
      installHook({
        hook: "./fixtures/use-counter.json",
        cwd: tempDir,
        yes: true,
        overwrite: true,
      }),
    ).rejects.toThrow("disk failure");

    await expect(fs.readFile(existingHookPath, "utf8")).resolves.toBe(
      "export const original = true;\n",
    );
    await expect(
      fs.pathExists(path.join(tempDir, "src/hooks/use-counter.ts")),
    ).resolves.toBe(false);
  });

  it("installs the ts variant when tsconfig.json exists and no language flag is passed", async () => {
    const { installHook } = await import("../src/core/install");
    const hookDefinitionPath = path.join(tempDir, "fixtures/use-counter.json");

    await fs.writeJson(path.join(tempDir, "package.json"), {
      name: "fixture-project",
      version: "1.0.0",
    });
    await fs.writeFile(path.join(tempDir, "tsconfig.json"), "{}", "utf8");
    await fs.ensureDir(path.dirname(hookDefinitionPath));
    await fs.writeJson(hookDefinitionPath, {
      name: "use-counter",
      type: "registry:hook",
      files: [
        {
          type: "registry:hook",
          variants: {
            ts: {
              path: "registry/use-counter.ts",
              target: "hooks/use-counter.ts",
              content: "export function useCounter(): number { return 1; }\n",
            },
            js: {
              path: "registry/use-counter.js",
              target: "hooks/use-counter.js",
              content: "export function useCounter() { return 1; }\n",
            },
          },
        },
      ],
    });

    await installHook({
      hook: "./fixtures/use-counter.json",
      cwd: tempDir,
      yes: true,
    });

    await expect(
      fs.readFile(path.join(tempDir, "hooks/use-counter.ts"), "utf8"),
    ).resolves.toBe("export function useCounter(): number { return 1; }\n");
    await expect(
      fs.pathExists(path.join(tempDir, "hooks/use-counter.js")),
    ).resolves.toBe(false);
  });

  it("installs the js variant when tsconfig.json is absent and no language flag is passed", async () => {
    const { installHook } = await import("../src/core/install");
    const hookDefinitionPath = path.join(tempDir, "fixtures/use-counter.json");

    await fs.writeJson(path.join(tempDir, "package.json"), {
      name: "fixture-project",
      version: "1.0.0",
    });
    await fs.ensureDir(path.dirname(hookDefinitionPath));
    await fs.writeJson(hookDefinitionPath, {
      name: "use-counter",
      type: "registry:hook",
      files: [
        {
          type: "registry:hook",
          variants: {
            ts: {
              path: "registry/use-counter.ts",
              target: "hooks/use-counter.ts",
              content: "export function useCounter(): number { return 1; }\n",
            },
            js: {
              path: "registry/use-counter.js",
              target: "hooks/use-counter.js",
              content: "export function useCounter() { return 1; }\n",
            },
          },
        },
      ],
    });

    await installHook({
      hook: "./fixtures/use-counter.json",
      cwd: tempDir,
      yes: true,
    });

    await expect(
      fs.readFile(path.join(tempDir, "hooks/use-counter.js"), "utf8"),
    ).resolves.toBe("export function useCounter() { return 1; }\n");
    await expect(
      fs.pathExists(path.join(tempDir, "hooks/use-counter.ts")),
    ).resolves.toBe(false);
  });

  it("lets the js flag override a ts project", async () => {
    const { installHook } = await import("../src/core/install");
    const hookDefinitionPath = path.join(tempDir, "fixtures/use-counter.json");

    await fs.writeJson(path.join(tempDir, "package.json"), {
      name: "fixture-project",
      version: "1.0.0",
    });
    await fs.writeFile(path.join(tempDir, "tsconfig.json"), "{}", "utf8");
    await fs.ensureDir(path.dirname(hookDefinitionPath));
    await fs.writeJson(hookDefinitionPath, {
      name: "use-counter",
      type: "registry:hook",
      files: [
        {
          type: "registry:hook",
          variants: {
            ts: {
              path: "registry/use-counter.ts",
              target: "hooks/use-counter.ts",
              content: "export function useCounter(): number { return 1; }\n",
            },
            js: {
              path: "registry/use-counter.js",
              target: "hooks/use-counter.js",
              content: "export function useCounter() { return 1; }\n",
            },
          },
        },
      ],
    });

    await installHook({
      hook: "./fixtures/use-counter.json",
      cwd: tempDir,
      yes: true,
      lang: "js",
    });

    await expect(
      fs.readFile(path.join(tempDir, "hooks/use-counter.js"), "utf8"),
    ).resolves.toBe("export function useCounter() { return 1; }\n");
  });

  it("lets the ts flag override a js project", async () => {
    const { installHook } = await import("../src/core/install");
    const hookDefinitionPath = path.join(tempDir, "fixtures/use-counter.json");

    await fs.writeJson(path.join(tempDir, "package.json"), {
      name: "fixture-project",
      version: "1.0.0",
    });
    await fs.ensureDir(path.dirname(hookDefinitionPath));
    await fs.writeJson(hookDefinitionPath, {
      name: "use-counter",
      type: "registry:hook",
      files: [
        {
          type: "registry:hook",
          variants: {
            ts: {
              path: "registry/use-counter.ts",
              target: "hooks/use-counter.ts",
              content: "export function useCounter(): number { return 1; }\n",
            },
            js: {
              path: "registry/use-counter.js",
              target: "hooks/use-counter.js",
              content: "export function useCounter() { return 1; }\n",
            },
          },
        },
      ],
    });

    await installHook({
      hook: "./fixtures/use-counter.json",
      cwd: tempDir,
      yes: true,
      lang: "ts",
    });

    await expect(
      fs.readFile(path.join(tempDir, "hooks/use-counter.ts"), "utf8"),
    ).resolves.toBe("export function useCounter(): number { return 1; }\n");
  });

  it("uses the same resolved language for registry dependencies", async () => {
    const { installHook } = await import("../src/core/install");
    const hookDefinitionPath = path.join(tempDir, "fixtures/use-counter.json");

    await fs.writeJson(path.join(tempDir, "package.json"), {
      name: "fixture-project",
      version: "1.0.0",
    });
    await fs.ensureDir(path.dirname(hookDefinitionPath));
    await fs.writeJson(hookDefinitionPath, {
      name: "use-counter",
      type: "registry:hook",
      registryDependencies: ["use-shared"],
      files: [
        {
          type: "registry:hook",
          variants: {
            ts: {
              path: "registry/use-counter.ts",
              target: "hooks/use-counter.ts",
              content: "export function useCounter(): number { return 1; }\n",
            },
            js: {
              path: "registry/use-counter.js",
              target: "hooks/use-counter.js",
              content: "export function useCounter() { return 1; }\n",
            },
          },
        },
      ],
    });

    fetchItem.mockResolvedValue({
      name: "use-shared",
      type: "registry:hook",
      files: [
        {
          type: "registry:hook",
          variants: {
            ts: {
              path: "registry/use-shared.ts",
              target: "hooks/use-shared.ts",
              content: "export const shared = 1 as const;\n",
            },
            js: {
              path: "registry/use-shared.js",
              target: "hooks/use-shared.js",
              content: "export const shared = 1;\n",
            },
          },
        },
      ],
    });

    await installHook({
      hook: "./fixtures/use-counter.json",
      cwd: tempDir,
      yes: true,
      lang: "js",
    });

    await expect(
      fs.readFile(path.join(tempDir, "hooks/use-counter.js"), "utf8"),
    ).resolves.toBe("export function useCounter() { return 1; }\n");
    await expect(
      fs.readFile(path.join(tempDir, "hooks/use-shared.js"), "utf8"),
    ).resolves.toBe("export const shared = 1;\n");
    await expect(
      fs.pathExists(path.join(tempDir, "hooks/use-shared.ts")),
    ).resolves.toBe(false);
  });

  it("warns once and installs legacy hooks unchanged in js mode", async () => {
    const { installHook } = await import("../src/core/install");
    const hookDefinitionPath = path.join(tempDir, "fixtures/use-counter.json");

    await fs.writeJson(path.join(tempDir, "package.json"), {
      name: "fixture-project",
      version: "1.0.0",
    });
    await fs.ensureDir(path.dirname(hookDefinitionPath));
    await fs.writeJson(hookDefinitionPath, {
      name: "use-counter",
      type: "registry:hook",
      files: [
        {
          path: "registry/use-counter.ts",
          target: "hooks/use-counter.ts",
          type: "registry:hook",
          content: "export function useCounter(): number { return 1; }\n",
        },
      ],
    });

    await installHook({
      hook: "./fixtures/use-counter.json",
      cwd: tempDir,
      yes: true,
      lang: "js",
    });

    await expect(
      fs.readFile(path.join(tempDir, "hooks/use-counter.ts"), "utf8"),
    ).resolves.toBe("export function useCounter(): number { return 1; }\n");
    expect(getConsoleOutput(consoleLogSpy)).toContain(
      "Warning: Installing a legacy hook without a dedicated JS variant. Using the original file content as-is.",
    );
  });

  const type = "registry:hook";
  const main = {
    name: "use-root",
    type,
    files: [{ path: "use-root.js", type, content: "root" }],
  };
  const shared = {
    name: "use-shared",
    type,
    files: [{ path: "use-shared.js", type, content: "shared" }],
  };
  async function fixture(data: object) {
    await fs.writeJson(path.join(tempDir, "package.json"), { name: "app" });
    await fs.writeJson(path.join(tempDir, "fixture.json"), data);
    const { installHook } = await import("../src/core/install");
    return (overwrite = false) =>
      installHook({ cwd: tempDir, hook: "fixture.json", yes: true, overwrite });
  }

  it("rejects conflicting files before creating a hooks directory", async () => {
    const run = await fixture({
      ...main,
      files: [
        ...main.files,
        { ...main.files[0], path: "hooks/use-root.js", content: "other" },
      ],
    });
    await expect(run()).rejects.toThrow("Conflicting hook target");
    expect(await fs.pathExists(path.join(tempDir, "hooks"))).toBe(false);
  });

  it("blocks symlinks at the hook root and file, including dangling links", async () => {
    const run = await fixture(main);
    const hooks = path.join(tempDir, "hooks");
    const outside = path.join(tempDir, "outside");
    await fs.ensureDir(outside);
    await fs.symlink(outside, hooks);
    await expect(run(true)).rejects.toThrow("symbolic link");
    await fs.unlink(hooks);
    await fs.ensureDir(hooks);
    await fs.symlink(
      path.join(outside, "missing.js"),
      path.join(hooks, "use-root.js"),
    );
    await expect(run(true)).rejects.toThrow("symbolic link");
    expect(await fs.readdir(outside)).toEqual([]);
  });

  it("stops before writes on missing or unsafe transitive inputs", async () => {
    const run = await fixture({
      ...main,
      registryDependencies: ["use-shared"],
    });
    fetchItem
      .mockResolvedValueOnce({
        ...shared,
        files: [{ type, path: "shared.js" }],
      })
      .mockResolvedValueOnce({ ...shared, dependencies: ["file:../outside"] });
    await expect(run()).rejects.toThrow("Missing file content");
    await expect(run()).rejects.toThrow("Invalid package specifier");
    expect(await fs.pathExists(path.join(tempDir, "hooks"))).toBe(false);
    expect(installDependenciesMock).not.toHaveBeenCalled();
  });

  it("protects dependency files from silent replacement and skips identical files", async () => {
    const run = await fixture({
      ...main,
      registryDependencies: ["use-shared"],
    });
    fetchItem.mockResolvedValue(shared);
    const target = path.join(tempDir, "hooks/use-shared.js");
    await fs.outputFile(target, "custom");
    await expect(run()).rejects.toThrow("--overwrite");
    expect(await fs.readFile(target, "utf8")).toBe("custom");
    expect(await fs.pathExists(path.join(tempDir, "hooks/use-root.js"))).toBe(
      false,
    );
    await run(true);
    const before = await fs.stat(target);
    await run();
    expect((await fs.stat(target)).ino).toBe(before.ino);
  });

  it("deduplicates cycles and includes transitive package dependencies", async () => {
    const run = await fixture({
      ...main,
      registryDependencies: ["use-shared", "useShared"],
      devDependencies: ["react"],
    });
    fetchItem.mockResolvedValue({
      ...shared,
      registryDependencies: ["use-root"],
      dependencies: ["react", "@scope/pkg@^1.0.0"],
      devDependencies: ["@types/react"],
    });
    await run();
    expect(fetchItem).toHaveBeenCalledTimes(1);
    expect(fetchItem).toHaveBeenCalledWith("use-shared");
    expect(installDependenciesMock).toHaveBeenCalledWith(
      ["react", "@scope/pkg@^1.0.0"],
      ["@types/react"],
      tempDir,
      "npm",
      expect.any(AbortSignal),
    );
  });

  it("restores original bytes, mode and package metadata on package manager failure", async () => {
    const run = await fixture({ ...main, dependencies: ["react"] });
    const target = path.join(tempDir, "hooks/use-root.js");
    const original = Buffer.from([0xff, 0xf0, 0x00]);
    await fs.outputFile(target, original, { mode: 0o600 });
    const manifest = path.join(tempDir, "package.json");
    const lock = path.join(tempDir, "package-lock.json");
    installDependenciesMock.mockImplementationOnce(async () => {
      await fs.writeJson(manifest, { changed: true });
      await fs.writeJson(lock, {});
      throw new Error("install failed");
    });
    const listeners = process.listenerCount("SIGINT");
    await expect(run(true)).rejects.toThrow("install failed");
    expect(process.listenerCount("SIGINT")).toBe(listeners);
    expect(await fs.readFile(target)).toEqual(original);
    if (process.platform !== "win32")
      expect((await fs.stat(target)).mode & 0o777).toBe(0o600);
    expect(await fs.readJson(manifest)).toEqual({ name: "app" });
    expect(await fs.pathExists(lock)).toBe(false);
    expect(getConsoleOutput(consoleLogSpy)).not.toContain(
      "installed successfully",
    );
  });

  it("rolls back an interrupted installation before reporting the signal", async () => {
    const run = await fixture({ ...main, dependencies: ["react"] });
    const before = process.listeners("SIGTERM");
    installDependenciesMock.mockImplementationOnce(async () => {
      const interrupt = process
        .listeners("SIGTERM")
        .find((fn) => !before.includes(fn));
      expect(interrupt).toBeDefined();
      interrupt!("SIGTERM");
    });
    await expect(run()).rejects.toMatchObject({ exitCode: 143 });
    expect(process.listeners("SIGTERM")).toEqual(before);
    expect(await fs.pathExists(path.join(tempDir, "hooks/use-root.js"))).toBe(
      false,
    );
  });

  it("preserves intervening edits to new and overwritten hook files on rollback", async () => {
    const run = await fixture({
      ...main,
      files: [...main.files, ...shared.files],
      dependencies: ["react"],
    });
    const targets = ["use-root.js", "use-shared.js"].map((name) =>
      path.join(tempDir, "hooks", name),
    );
    await fs.outputFile(targets[0], "before");
    installDependenciesMock.mockImplementationOnce(async () => {
      for (const target of targets) await fs.writeFile(target, "edited");
      throw new Error("install failed");
    });
    await expect(run(true)).rejects.toThrow("install failed");
    for (const target of targets)
      expect(await fs.readFile(target, "utf8")).toBe("edited");
    expect(getConsoleOutput(consoleErrorSpy)).toContain("Skipped rollback");
  });

  it("applies the source size limit before stripping directives", async () => {
    const content = '"use client";\n' + "\n".repeat(1024 * 1024);
    const run = await fixture({
      ...main,
      files: [{ ...main.files[0], content }],
    });
    await expect(run()).rejects.toThrow("installation limits");
    expect(await fs.pathExists(path.join(tempDir, "hooks"))).toBe(false);
  });

  it("stops before package managers and file changes in offline mode", async () => {
    const run = await fixture({ ...main, dependencies: ["react"] });
    vi.stubEnv("USELAB_OFFLINE", "1");
    await expect(run()).rejects.toThrow(
      "Cannot install package dependencies offline",
    );
    expect(installDependenciesMock).not.toHaveBeenCalled();
    expect(await fs.pathExists(path.join(tempDir, "hooks"))).toBe(false);
  });
});
