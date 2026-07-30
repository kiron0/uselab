import fs from "fs-extra";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("ora", () => {
  const createSpinner = () => ({
    text: "",
    start() {
      return this;
    },
    succeed() {
      return this;
    },
    fail() {
      return this;
    },
    stop() {
      return this;
    },
  });

  return {
    default: () => createSpinner(),
  };
});

describe("installHook", () => {
  let tempDir: string;
  let processExitSpy: ReturnType<typeof vi.spyOn>;
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "uselab-install-"));
    installDependenciesMock.mockReset();
    consoleLogSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    processExitSpy = vi.spyOn(process, "exit").mockImplementation(((
      code?: string | number | null,
    ) => {
      throw new Error(`process.exit:${code ?? 0}`);
    }) as never);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await fs.remove(tempDir);
  });

  function getConsoleOutput(spy: ReturnType<typeof vi.spyOn>): string {
    return spy.mock.calls
      .flat()
      .map((value) => String(value))
      .join("\n");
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
    ).rejects.toThrow("process.exit:1");

    await expect(
      fs.pathExists(path.join(outsideDir, "use-escape.js")),
    ).resolves.toBe(false);
  });

  it("restores overwritten files when installation fails after writing", async () => {
    const { installHook } = await import("../src/core/install");
    const nestedHooksDir = path.join(tempDir, "src/hooks/nested");
    const existingHookPath = path.join(nestedHooksDir, "use-counter.ts");
    const hookDefinitionPath = path.join(tempDir, "fixtures/use-counter.json");
    const originalMove = fs.move.bind(fs);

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

    vi.spyOn(fs, "move").mockImplementation(async (src, dest, options) => {
      if (String(dest).endsWith(`${path.sep}use-toggle.ts`)) {
        throw new Error("disk failure");
      }

      return originalMove(src, dest, options);
    });

    await expect(
      installHook({
        hook: "./fixtures/use-counter.json",
        cwd: tempDir,
        yes: true,
      }),
    ).rejects.toThrow("process.exit:1");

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

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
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
        }),
      }),
    );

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
});
