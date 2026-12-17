import { transformSync } from "@babel/core";
import presetTypeScript from "@babel/preset-typescript";
import fs from "fs-extra";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildRegistry } from "../src/core/build";

function transpile(content: string, filePath: string): string {
  const transformed = transformSync(content, {
    filename: filePath,
    babelrc: false,
    configFile: false,
    comments: true,
    compact: false,
    retainLines: true,
    presets: [
      [
        presetTypeScript,
        {
          onlyRemoveTypeImports: true,
        },
      ],
    ],
  });

  if (!transformed?.code) {
    throw new Error(`Failed to transpile ${filePath}`);
  }

  return (
    transformed.code
      .replace(/;(\r?\n)/g, "$1")
      .replace(/(\r?\n){3,}/g, "\n\n")
      .trimEnd() + "\n"
  );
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
    const sourceContent =
      "export function useCounter(): number { return 1; }\n";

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
    const sourceContent =
      "export function useCounter(): number { return 1; }\n";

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

  it("formats generated javascript output for readability", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});

    const registryPath = path.join(tempDir, "registry.json");
    const sourceFilePath = path.join(tempDir, "src/hooks/use-socket.ts");
    const sourceContent =
      'import * as React from "react"\n\ninterface Options {\n  enabled?: boolean\n}\n\nexport function useSocket(options: Options = {}) {\n  const [ready, setReady] = React.useState(false)\n\n  React.useEffect(() => {\n    setReady(options.enabled ?? true)\n  }, [options.enabled])\n\n  return { ready }\n}\n';

    await fs.ensureDir(path.dirname(sourceFilePath));
    await fs.writeFile(sourceFilePath, sourceContent, "utf8");
    await fs.writeJson(registryPath, {
      name: "local-registry",
      homepage: "https://example.com",
      items: [
        {
          name: "use-socket",
          type: "registry:hook",
          files: [
            {
              path: "src/hooks/use-socket.ts",
              type: "registry:hook",
              target: "hooks/use-socket.ts",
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

    const built = await fs.readJson(path.join(tempDir, "dist/use-socket.json"));
    const jsContent = built.files[0].variants.js.content as string;

    expect(jsContent).not.toContain("interface Options");
    expect(jsContent).toContain('import * as React from "react"');
    expect(jsContent).toContain("React.useEffect(() => {");
    expect(jsContent).toContain("return { ready }");
    expect(jsContent).toContain("\n\nexport function useSocket");
    expect(jsContent).toContain('import * as React from "react";');
    expect(jsContent).toContain("return { ready };");
  });

  it("rejects registry item names that could escape the output directory", async () => {
    await fs.writeJson(path.join(tempDir, "registry.json"), {
      name: "local-registry",
      homepage: "https://example.com",
      items: [
        {
          name: "../../outside",
          type: "registry:hook",
          files: [],
        },
      ],
    });

    await expect(
      buildRegistry({
        registry: "registry.json",
        output: "dist",
        cwd: tempDir,
      }),
    ).rejects.toThrow("Invalid registry item name");

    await expect(
      fs.pathExists(path.resolve(tempDir, "../../outside.json")),
    ).resolves.toBe(false);
  });

  it("rejects source files outside the build working directory", async () => {
    await fs.writeJson(path.join(tempDir, "registry.json"), {
      name: "local-registry",
      homepage: "https://example.com",
      items: [
        {
          name: "use-outside",
          type: "registry:hook",
          files: [
            {
              path: "../secret.ts",
              type: "registry:hook",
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
    ).rejects.toThrow("Invalid source path");
  });

  it("rejects source symlinks that resolve outside the build directory", async () => {
    const outsidePath = path.join(
      path.dirname(tempDir),
      `${path.basename(tempDir)}-outside.ts`,
    );

    await fs.writeFile(outsidePath, "export const secret = true;\n", "utf8");
    await fs.symlink(outsidePath, path.join(tempDir, "linked.ts"));
    await fs.writeJson(path.join(tempDir, "registry.json"), {
      name: "local-registry",
      homepage: "https://example.com",
      items: [
        {
          name: "use-linked",
          type: "registry:hook",
          files: [
            {
              path: "linked.ts",
              type: "registry:hook",
            },
          ],
        },
      ],
    });

    try {
      await expect(
        buildRegistry({
          registry: "registry.json",
          output: "dist",
          cwd: tempDir,
        }),
      ).rejects.toThrow("Refusing symbolic link");
    } finally {
      await fs.remove(outsidePath);
    }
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

  async function writeFixture(source: string) {
    await fs.writeJson(path.join(tempDir, "registry.json"), {
      name: "fixture",
      homepage: "https://example.com",
      items: [
        {
          name: "use-fixture",
          type: "registry:hook",
          files: [{ type: "registry:hook", path: source }],
        },
      ],
    });
    return { cwd: tempDir, registry: "registry.json", output: "dist" };
  }

  it("preserves template whitespace and rewrites relative imports for generated JSX", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const options = await writeFixture("fixture.ts");
    await fs.writeFile(
      path.join(tempDir, "fixture.ts"),
      'import { Box } from "./box.tsx";\nimport { Model } from "./types.ts";\nexport const text: Model = `a\n\n\nb`;\nexport {Box};\n',
    );
    await buildRegistry(options);
    const output = await fs.readJson(
      path.join(tempDir, "dist/use-fixture.json"),
    );
    const code = output.files[0].variants.js.content;
    expect(code).toContain("a\n\n\nb");
    expect(code).toContain("./box.jsx");
    expect(code).not.toContain("types.ts");
  });

  it("refuses to embed hidden project configuration", async () => {
    const options = await writeFixture(".env");
    await fs.writeFile(path.join(tempDir, ".env"), "PRIVATE=secret");
    await expect(buildRegistry(options)).rejects.toThrow("Invalid source path");
    expect(
      await fs.pathExists(path.join(tempDir, "dist/use-fixture.json")),
    ).toBe(false);
  });

  it("does not embed hard-linked secrets or silently corrupt invalid UTF-8", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const options = await writeFixture("fixture.js");
    const source = path.join(tempDir, "fixture.js");
    const secret = path.join(tempDir, ".env");
    await fs.writeFile(secret, "PRIVATE=secret");
    await fs.link(secret, source);
    await expect(buildRegistry(options)).rejects.toThrow("hard-linked");
    await fs.unlink(source);
    await fs.writeFile(source, Buffer.from([0xff]));
    await expect(buildRegistry(options)).rejects.toThrow("Invalid UTF-8");
    expect(
      await fs.pathExists(path.join(tempDir, "dist/use-fixture.json")),
    ).toBe(false);
  });

  it("protects metadata and unrelated JSON in nested output directories", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const options = await writeFixture("fixture.js");
    await fs.writeFile(path.join(tempDir, "fixture.js"), "export {}");
    const input = path.join(tempDir, options.registry);
    const definition = await fs.readJson(input);
    for (const name of ["package", "tsconfig", "package-lock", "use-fixture"]) {
      definition.items[0].name = name;
      await fs.writeJson(input, definition);
      const target = path.join(tempDir, "dist", name + ".json");
      await fs.outputJson(target, { original: true });
      await expect(buildRegistry(options)).rejects.toThrow(
        /metadata|unrelated/,
      );
      expect(await fs.readJson(target)).toEqual({ original: true });
    }
    await expect(
      buildRegistry({ ...options, output: "node_modules/pkg" }),
    ).rejects.toThrow("output directory");
  });

  it("keeps the previous build intact when a later hook fails validation", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const options = await writeFixture("fixture.js");
    const source = path.join(tempDir, "fixture.js");
    await fs.writeFile(source, "before");
    await buildRegistry(options);
    await fs.writeFile(source, "after");
    const input = path.join(tempDir, options.registry);
    const definition = await fs.readJson(input);
    definition.items.push({
      ...definition.items[0],
      name: "use-broken",
      files: [{ type: "registry:hook", path: "missing.ts" }],
    });
    await fs.writeJson(input, definition);
    await expect(buildRegistry(options)).rejects.toThrow("File not found");
    const output = path.join(tempDir, "dist/use-fixture.json");
    expect((await fs.readJson(output)).files[0].content).toBe("before");
    expect(await fs.readdir(path.dirname(output))).toEqual([
      "use-fixture.json",
    ]);
    await fs.writeFile(path.join(tempDir, "missing.ts"), "export {}");
    await buildRegistry(options);
    expect((await fs.readJson(output)).files[0].content).toBe("after");
  });

  it("rewrites relative CommonJS imports and preserves shadowed require calls", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const options = await writeFixture("fixture.cts");
    await fs.writeFile(
      path.join(tempDir, "fixture.cts"),
      'const x = require("./other.cts"); function local(require: any){ return require("./keep.ts") }',
    );
    await buildRegistry(options);
    const hook = await fs.readJson(path.join(tempDir, "dist/use-fixture.json"));
    expect(hook.files[0].variants.js.path).toBe("fixture.cjs");
    expect(hook.files[0].variants.js.content).toContain("./other.cjs");
    expect(hook.files[0].variants.js.content).toContain("./keep.ts");
  });

  it("does not follow symlinks in output paths", async () => {
    const options = await writeFixture("fixture.js");
    const outside = path.join(tempDir, "other.json");
    await fs.writeFile(outside, "original");
    await fs.writeFile(path.join(tempDir, "fixture.js"), "export {}");
    await fs.ensureDir(path.join(tempDir, "dist"));
    await fs.symlink(outside, path.join(tempDir, "dist/use-fixture.json"));
    await expect(buildRegistry(options)).rejects.toThrow("symbolic link");
    expect(await fs.readFile(outside, "utf8")).toBe("original");
  });

  it("reports syntax error locations without copying source into logs", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const options = await writeFixture("fixture.ts");
    await fs.writeFile(
      path.join(tempDir, "fixture.ts"),
      'const key = "private";\nexport const X = ;',
    );
    await expect(buildRegistry(options)).rejects.toThrow(
      /^Failed to transpile TypeScript file fixture\.ts at line 2, column \d+$/,
    );
  });
});
