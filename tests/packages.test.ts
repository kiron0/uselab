import { EventEmitter } from "node:events";
import os from "node:os";
import path from "node:path";
import fs from "fs-extra";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installDependencies } from "../src/core/utils";

const spawn = vi.hoisted(() => vi.fn());
vi.mock("cross-spawn", () => ({ default: spawn }));

describe("package manager boundaries", () => {
  let cwd: string;
  beforeEach(async () => {
    cwd = await fs.mkdtemp(path.join(os.tmpdir(), "uselab-package-"));
    spawn.mockReset().mockImplementation(() => {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("close", 0));
      return child;
    });
  });
  afterEach(async () => {
    await fs.remove(cwd);
  });

  it("validates both dependency lists before starting either command", async () => {
    for (const invalid of [
      "--global",
      "pkg@file:../path",
      "file.tgz",
      "github:owner/repo",
      "https://example.com/test",
      "bad spec",
      "pkg@npm:other",
      "org/repo",
      "a\nb",
    ]) {
      await expect(
        installDependencies(["react"], [invalid], cwd, "npm"),
      ).rejects.toThrow("Invalid package specifier");
    }
    expect(spawn).not.toHaveBeenCalled();
  });

  it.each(["bun", "npm", "pnpm", "yarn"])(
    "disables scripts for %s and passes package names as arguments",
    async (manager) => {
      await installDependencies(["react@^19"], ["@types/react"], cwd, manager);
      const flags =
        manager === "npm"
          ? ["--ignore-scripts", "--no-audit"]
          : ["--ignore-scripts"];
      expect(spawn).toHaveBeenNthCalledWith(
        1,
        manager,
        ["add", ...flags, "react@^19"],
        expect.objectContaining({ cwd, shell: false }),
      );
      expect(spawn).toHaveBeenNthCalledWith(
        2,
        manager,
        ["add", "-D", ...flags, "@types/react"],
        expect.objectContaining({ cwd, shell: false }),
      );
    },
  );

  it("uses the modern Yarn build mode before a lockfile exists", async () => {
    await fs.writeJson(path.join(cwd, "package.json"), {
      packageManager: "yarn@4.0.0",
    });
    await installDependencies(["react"], [], cwd);
    expect(spawn).toHaveBeenCalledWith(
      "yarn",
      ["add", "--mode=skip-build", "react"],
      expect.anything(),
    );
  });
});
