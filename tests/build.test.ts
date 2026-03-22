import fs from "fs-extra";
import os from "os";
import path from "path";
import ts from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildRegistry } from "../src/core/build";

function transpile(content: string, filePath: string): string {
  return ts.transpileModule(content, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2020,
      jsx: filePath.endsWith(".tsx") ? ts.JsxEmit.Preserve : ts.JsxEmit.None,
    },
    fileName: filePath,
  }).outputText;
}

describe("buildRegistry", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "uselab-build-"));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.remove(tempDir);
  });

  it("builds ts source files into ts and generated js variants", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});

    const registryPath = path.join(tempDir, "registry.json");
    const sourceFilePath = path.join(tempDir, "src/hooks/use-counter.ts");
    const sourceContent = "export function useCounter(): number { return 1; }\n";

    await fs.ensureDir(path.dirname(sourceFilePath));
    await fs.writeFile(sourceFilePath, sourceContent, "utf8");
    await fs.writeJson(registryPath, {
      name: "local-registry",
      homepage: "https://example.com",
      items: [
        {
          name: "use-counter",
          type: "registry:hook",
          title: "Use Counter",
          description: "A counter hook",
          dependencies: ["react"],
          files: [
            {
              path: "src/hooks/use-counter.ts",
              type: "registry:hook",
              target: "hooks/use-counter.ts",
            },
          ],
        },
      ],
    });

    await buildRegistry({
      registry: "registry.json",
      output: "dist",
      cwd: tempDir,
    });

    const outputPath = path.join(tempDir, "dist/use-counter.json");
    await expect(fs.pathExists(outputPath)).resolves.toBe(true);
    await expect(fs.readJson(outputPath)).resolves.toEqual({
      $schema: "https://usekit.vercel.app/schema/registry-item.json",
      name: "use-counter",
      type: "registry:hook",
      title: "Use Counter",
      description: "A counter hook",
      dependencies: ["react"],
      devDependencies: undefined,
      registryDependencies: undefined,
      files: [
        {
          type: "registry:hook",
          variants: {
            ts: {
              path: "src/hooks/use-counter.ts",
              content: sourceContent,
              target: "hooks/use-counter.ts",
            },
            js: {
              path: "src/hooks/use-counter.js",
              content: transpile(sourceContent, "src/hooks/use-counter.ts"),
              target: "hooks/use-counter.js",
            },
          },
        },
      ],
    });
  });

  it("builds explicit variant definitions from ts source and generated js output", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});

    const registryPath = path.join(tempDir, "registry.json");
    const tsSourceFilePath = path.join(tempDir, "src/hooks/use-counter.ts");
    const sourceContent = "export function useCounter(): number { return 1; }\n";

    await fs.ensureDir(path.dirname(tsSourceFilePath));
    await fs.writeFile(tsSourceFilePath, sourceContent, "utf8");
    await fs.writeJson(registryPath, {
      name: "local-registry",
      homepage: "https://example.com",
      items: [
        {
          name: "use-counter",
          type: "registry:hook",
          files: [
            {
              type: "registry:hook",
              variants: {
                ts: {
                  path: "src/hooks/use-counter.ts",
                  target: "hooks/use-counter.ts",
                },
                js: {
                  path: "src/hooks/use-counter.js",
                  target: "hooks/use-counter.js",
                },
              },
            },
          ],
        },
      ],
    });

    await buildRegistry({
      registry: "registry.json",
      output: "dist",
      cwd: tempDir,
    });

    const outputPath = path.join(tempDir, "dist/use-counter.json");
    await expect(fs.readJson(outputPath)).resolves.toEqual({
      $schema: "https://usekit.vercel.app/schema/registry-item.json",
      name: "use-counter",
      type: "registry:hook",
      title: undefined,
      description: undefined,
      dependencies: undefined,
      devDependencies: undefined,
      registryDependencies: undefined,
      files: [
        {
          type: "registry:hook",
          variants: {
            ts: {
              path: "src/hooks/use-counter.ts",
              target: "hooks/use-counter.ts",
              content: sourceContent,
            },
            js: {
              path: "src/hooks/use-counter.js",
              target: "hooks/use-counter.js",
              content: transpile(sourceContent, "src/hooks/use-counter.ts"),
            },
          },
        },
      ],
    });
  });

  it("keeps legacy javascript source files unchanged", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});

    const registryPath = path.join(tempDir, "registry.json");
    const sourceFilePath = path.join(tempDir, "src/hooks/use-counter.js");
    const sourceContent = "export function useCounter() { return 1; }\n";

    await fs.ensureDir(path.dirname(sourceFilePath));
    await fs.writeFile(sourceFilePath, sourceContent, "utf8");
    await fs.writeJson(registryPath, {
      name: "local-registry",
      homepage: "https://example.com",
      items: [
        {
          name: "use-counter",
          type: "registry:hook",
          files: [
            {
              path: "src/hooks/use-counter.js",
              type: "registry:hook",
              target: "hooks/use-counter.js",
            },
          ],
        },
      ],
    });

    await buildRegistry({
      registry: "registry.json",
      output: "dist",
      cwd: tempDir,
    });

    const outputPath = path.join(tempDir, "dist/use-counter.json");
    await expect(fs.readJson(outputPath)).resolves.toEqual({
      $schema: "https://usekit.vercel.app/schema/registry-item.json",
      name: "use-counter",
      type: "registry:hook",
      title: undefined,
      description: undefined,
      dependencies: undefined,
      devDependencies: undefined,
      registryDependencies: undefined,
      files: [
        {
          path: "src/hooks/use-counter.js",
          content: sourceContent,
          type: "registry:hook",
          target: "hooks/use-counter.js",
        },
      ],
    });
  });

  it("throws when the registry file does not exist", async () => {
    await expect(
      buildRegistry({
        registry: "missing.json",
        output: "dist",
        cwd: tempDir,
      }),
    ).rejects.toThrow(
      `Registry file not found: ${path.join(tempDir, "missing.json")}`,
    );
  });

  it("throws when a declared ts variant source file does not exist", async () => {
    const registryPath = path.join(tempDir, "registry.json");

    await fs.writeJson(registryPath, {
      name: "local-registry",
      homepage: "https://example.com",
      items: [
        {
          name: "use-counter",
          type: "registry:hook",
          files: [
            {
              type: "registry:hook",
              variants: {
                ts: {
                  path: "src/hooks/use-counter.ts",
                },
                js: {
                  path: "src/hooks/use-counter.js",
                },
              },
            },
          ],
        },
      ],
    });

    await expect(
      buildRegistry({
        registry: "registry.json",
        output: "dist",
        cwd: tempDir,
      }),
    ).rejects.toThrow(
      `File not found: ${path.join(tempDir, "src/hooks/use-counter.ts")}`,
    );
  });
});
