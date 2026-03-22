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
    await fs.remove(tempDir);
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
});
