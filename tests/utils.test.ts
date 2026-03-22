import fs from "fs-extra";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  detectHookSource,
  findSimilarHooks,
  formatHookName,
  getImportPathFromProjectRoot,
  getHooksDir,
  readHookFromLocalPath,
  removeUseClientDirective,
  resolveHookInstallPath,
  validateHookName,
} from "../src/core/utils";

describe("utils", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "uselab-utils-"));
  });

  afterEach(async () => {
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
});
