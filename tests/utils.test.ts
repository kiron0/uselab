import fs from "fs-extra";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  detectProjectLanguage,
  detectHookSource,
  findSimilarHooks,
  formatHookName,
  getPackageManager,
  getImportPathFromProjectRoot,
  getHooksDir,
  hasNextDependency,
  normalizeRegistryFileForLanguage,
  installDependencies,
  readHookFromLocalPath,
  removeUseClientDirective,
  resolveInstallLanguage,
  resolveHookInstallPath,
  validateHookName,
} from "../src/core/utils";

describe("utils", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "uselab-utils-"));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await fs.remove(tempDir);
  });

  it("validates camelCase and kebab-case hook names", () => {
    expect(validateHookName("useCounter")).toBe(true);
    expect(validateHookName("use-counter")).toBe(true);
    expect(validateHookName("UseCounter")).toBe(false);
    expect(validateHookName("use_counter")).toBe(false);
  });

  it("formats hook names into kebab-case", () => {
    expect(formatHookName("useCounter")).toBe("use-counter");
    expect(formatHookName("use counter")).toBe("use-counter");
    expect(formatHookName("use_counter")).toBe("use-counter");
  });

  it("detects registry, local, and url hook sources", () => {
    expect(detectHookSource("use-counter")).toBe("registry");
    expect(detectHookSource("./hooks/use-counter.json")).toBe("local");
    expect(detectHookSource("https://example.com/use-counter.json")).toBe(
      "url",
    );
  });

  it("returns the configured hooks directory when uselab.json exists", async () => {
    await fs.writeJson(path.join(tempDir, "uselab.json"), {
      hooks: "app/hooks",
    });

    await expect(getHooksDir(tempDir)).resolves.toBe(
      path.join(tempDir, "app/hooks"),
    );
  });

  it("falls back to src/hooks when src exists", async () => {
    await fs.ensureDir(path.join(tempDir, "src"));

    await expect(getHooksDir(tempDir)).resolves.toBe(
      path.join(tempDir, "src/hooks"),
    );
  });

  it("falls back to hooks at the project root when src is absent", async () => {
    await expect(getHooksDir(tempDir)).resolves.toBe(
      path.join(tempDir, "hooks"),
    );
  });

  it("reads hook definitions from a local json file", async () => {
    const hookPath = path.join(tempDir, "fixtures", "use-counter.json");
    const hook = {
      name: "use-counter",
      type: "registry:hook",
      files: [],
    };

    await fs.ensureDir(path.dirname(hookPath));
    await fs.writeJson(hookPath, hook);

    await expect(
      readHookFromLocalPath("./fixtures/use-counter.json", tempDir),
    ).resolves.toEqual(hook);
  });

  it("expands home-relative local hook paths", async () => {
    const fakeHome = path.join(tempDir, "home");
    const hookPath = path.join(fakeHome, "fixtures", "use-toggle.json");

    vi.spyOn(os, "homedir").mockReturnValue(fakeHome);

    await fs.ensureDir(path.dirname(hookPath));
    await fs.writeJson(hookPath, {
      name: "use-toggle",
      type: "registry:hook",
      files: [],
    });

    await expect(
      readHookFromLocalPath("~/fixtures/use-toggle.json"),
    ).resolves.toEqual({
      name: "use-toggle",
      type: "registry:hook",
      files: [],
    });
  });

  it("throws a useful error when the local hook file is missing", async () => {
    await expect(
      readHookFromLocalPath("./missing.json", tempDir),
    ).rejects.toThrow(
      `Failed to read hook from local path: Hook file not found: ${path.join(tempDir, "missing.json")}`,
    );
  });

  it("throws a useful error when the local hook file has invalid json", async () => {
    const invalidHookPath = path.join(tempDir, "invalid.json");
    await fs.writeFile(invalidHookPath, "{ invalid", "utf8");

    await expect(
      readHookFromLocalPath("./invalid.json", tempDir),
    ).rejects.toThrow(/Invalid JSON in hook file:/);
  });

  it("returns the closest matching hooks first", () => {
    const hooks = [
      { name: "use-toggle" },
      { name: "use-counter" },
      { name: "use-network-status" },
    ];

    expect(findSimilarHooks("counter", hooks)).toEqual([
      { name: "use-counter" },
    ]);
  });

  it("removes use client directives from hook file content", () => {
    const content = `"use client";

export const useCounter = () => 1;
`;

    expect(removeUseClientDirective(content)).toBe(
      "export const useCounter = () => 1;\n",
    );
  });

  it("resolves target paths within the configured hooks directory", () => {
    const hooksDir = path.join(tempDir, "src/hooks");

    expect(
      resolveHookInstallPath(
        hooksDir,
        "registry/use-counter.ts",
        "hooks/nested/use-counter.ts",
      ),
    ).toBe(path.join(hooksDir, "nested/use-counter.ts"));
  });

  it("removes registry prefixes from install paths", () => {
    const hooksDir = path.join(tempDir, "src/hooks");

    expect(
      resolveHookInstallPath(hooksDir, "registry/hooks/use-counter.js"),
    ).toBe(path.join(hooksDir, "use-counter.js"));
  });

  it("preserves explicit target paths even when they start with registry", () => {
    const hooksDir = path.join(tempDir, "src/hooks");

    expect(
      resolveHookInstallPath(
        hooksDir,
        "registry/hooks/use-counter.js",
        "registry/internal/use-counter.js",
      ),
    ).toBe(path.join(hooksDir, "registry/internal/use-counter.js"));
  });

  it("rejects hook target paths that escape the hooks directory", () => {
    const hooksDir = path.join(tempDir, "src/hooks");

    expect(() =>
      resolveHookInstallPath(
        hooksDir,
        "registry/use-counter.ts",
        "../escape.ts",
      ),
    ).toThrow(/Invalid hook target path:/);
  });

  it("builds import paths relative to the project root", () => {
    expect(
      getImportPathFromProjectRoot(
        tempDir,
        path.join(tempDir, "src/hooks/nested/use-counter.ts"),
      ),
    ).toBe("./src/hooks/nested/use-counter");
  });

  it("detects the package manager from lockfiles", async () => {
    await fs.writeFile(
      path.join(tempDir, "pnpm-lock.yaml"),
      "lockfile",
      "utf8",
    );

    await expect(getPackageManager(tempDir)).resolves.toBe("pnpm");
  });

  it("rejects dependency specifiers that inject package-manager options", async () => {
    await expect(
      installDependencies(["--prefix=/tmp/out"], [], tempDir, "npm"),
    ).rejects.toThrow("Invalid package specifier");
  });

  it("detects the project language from tsconfig.json", async () => {
    await fs.writeFile(path.join(tempDir, "tsconfig.json"), "{}", "utf8");

    await expect(detectProjectLanguage(tempDir)).resolves.toBe("ts");
  });

  it("detects the project language from app-specific tsconfig files", async () => {
    await fs.writeFile(path.join(tempDir, "tsconfig.app.json"), "{}", "utf8");

    await expect(detectProjectLanguage(tempDir)).resolves.toBe("ts");
  });

  it("treats jsconfig.json as a javascript project marker", async () => {
    await fs.writeFile(path.join(tempDir, "jsconfig.json"), "{}", "utf8");

    await expect(detectProjectLanguage(tempDir)).resolves.toBe("js");
  });

  it("detects the project language from typescript source files", async () => {
    await fs.ensureDir(path.join(tempDir, "src"));
    await fs.writeFile(
      path.join(tempDir, "src", "index.tsx"),
      "export const App = () => null;\n",
      "utf8",
    );

    await expect(detectProjectLanguage(tempDir)).resolves.toBe("ts");
  });

  it("detects the project language from javascript source files when ts files are absent", async () => {
    await fs.ensureDir(path.join(tempDir, "src"));
    await fs.writeFile(
      path.join(tempDir, "src", "index.jsx"),
      "export const App = () => null;\n",
      "utf8",
    );

    await expect(detectProjectLanguage(tempDir)).resolves.toBe("js");
  });

  it("falls back to package metadata when source files are absent", async () => {
    await fs.writeJson(path.join(tempDir, "package.json"), {
      devDependencies: {
        typescript: "^5.0.0",
      },
    });

    await expect(detectProjectLanguage(tempDir)).resolves.toBe("ts");
  });

  it("falls back to js when tsconfig.json is absent", async () => {
    await expect(detectProjectLanguage(tempDir)).resolves.toBe("js");
  });

  it("prefers the explicit install language over project detection", async () => {
    await fs.writeFile(path.join(tempDir, "tsconfig.json"), "{}", "utf8");

    await expect(resolveInstallLanguage({ lang: "js" }, tempDir)).resolves.toBe(
      "js",
    );
  });

  it("uses project detection when no explicit install language is provided", async () => {
    await fs.writeFile(path.join(tempDir, "tsconfig.json"), "{}", "utf8");

    await expect(
      resolveInstallLanguage({ lang: undefined }, tempDir),
    ).resolves.toBe("ts");
  });

  it("normalizes registry files for the requested language", () => {
    expect(
      normalizeRegistryFileForLanguage(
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
        "js",
      ),
    ).toEqual({
      path: "registry/use-counter.js",
      target: "hooks/use-counter.js",
      content: "export function useCounter() { return 1; }\n",
      type: "registry:hook",
    });
  });

  it("keeps legacy registry files unchanged during normalization", () => {
    expect(
      normalizeRegistryFileForLanguage(
        {
          path: "registry/use-counter.ts",
          target: "hooks/use-counter.ts",
          content: "export function useCounter(): number { return 1; }\n",
          type: "registry:hook",
        },
        "js",
      ),
    ).toEqual({
      path: "registry/use-counter.ts",
      target: "hooks/use-counter.ts",
      content: "export function useCounter(): number { return 1; }\n",
      type: "registry:hook",
    });
  });

  it("detects whether the project already depends on next", async () => {
    await fs.writeJson(path.join(tempDir, "package.json"), {
      dependencies: {
        react: "^19.0.0",
      },
      devDependencies: {
        next: "^15.0.0",
      },
    });

    await expect(hasNextDependency(tempDir)).resolves.toBe(true);
  });

  it("caches the registry index after the first fetch", async () => {
    vi.resetModules();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ items: [{ name: "use-counter" }] }));
    vi.stubGlobal("fetch", fetchMock);

    const { fetchRegistryIndex } = await import("../src/core/utils");

    await expect(fetchRegistryIndex()).resolves.toEqual({
      items: [{ name: "use-counter" }],
    });
    await expect(fetchRegistryIndex()).resolves.toEqual({
      items: [{ name: "use-counter" }],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("only removes a leading directive and preserves template text", () => {
    const text = "export const x = `\n'use client';\n`;\n";
    expect(removeUseClientDirective(text)).toBe(text);
    expect(removeUseClientDirective("'use client';\r\n" + text)).toBe(text);
    expect(removeUseClientDirective('"use client" + value')).toBe(
      '"use client" + value',
    );
  });

  it("rejects hidden, absolute, traversing and non-source hook targets", () => {
    for (const target of [
      ".env",
      "package.json",
      "/absolute.ts",
      "C:\\out.js",
      "a/../ok.js",
      "node_modules/m/index.js",
      ".git/change.ts",
      "hooks/a.js:alternate.ts",
    ]) {
      expect(() => resolveHookInstallPath(tempDir, "ok.ts", target)).toThrow(
        "Invalid hook target",
      );
    }
  });

  it("keeps configured hook roots in the project", async () => {
    for (const hooks of [
      ".",
      "../other",
      ".git/hooks",
      "node_modules/pkg",
      "",
    ]) {
      await fs.writeJson(path.join(tempDir, "uselab.json"), { hooks });
      await expect(getHooksDir(tempDir)).rejects.toThrow("Invalid");
    }
  });

  it("prefers the declared package manager over stale lockfiles", async () => {
    await fs.writeJson(path.join(tempDir, "package.json"), {
      packageManager: "bun@1.4.5",
    });
    await fs.writeFile(path.join(tempDir, "yarn.lock"), "");
    expect(await getPackageManager(tempDir)).toBe("bun");
  });
});
