import fs from "fs-extra";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildRegistry } from "../src/core/build";

describe("buildRegistry", () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "uselab-build-"));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await fs.remove(tempDir);
  });

  it("builds registry item json files with file contents", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});

    const registryPath = path.join(tempDir, "registry.json");
    const sourceFilePath = path.join(tempDir, "src/hooks/use-counter.ts");

    await fs.ensureDir(path.dirname(sourceFilePath));
    await fs.writeFile(
      sourceFilePath,
      "export function useCounter() { return 1; }\n",
      "utf8",
    );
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
          path: "src/hooks/use-counter.ts",
          content: "export function useCounter() { return 1; }\n",
          type: "registry:hook",
          target: "hooks/use-counter.ts",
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
});
