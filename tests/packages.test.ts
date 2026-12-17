import { EventEmitter } from "node:events";
import os from "node:os";
import path from "node:path";
import fs from "fs-extra";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installDependencies } from "../src/core/utils";

const spawn = vi.hoisted(() => vi.fn());
vi.mock("cross-spawn", () => ({ spawn }));

describe("package manager boundaries", () => {
  const managers = ["bun", "npm", "pnpm", "yarn"];
  let root: string;
  let cwd: string;
  function executable(name: string) {
    return process.platform === "win32"
      ? path.join(root, "bin", name + ".cmd")
      : name;
  }
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "uselab-package-"));
    cwd = path.join(root, "project");
    await fs.ensureDir(cwd);
    vi.stubEnv("PATH", path.join(root, "bin"));
    if (process.platform === "win32")
      for (const name of managers) await fs.outputFile(executable(name), "");
    spawn.mockReset().mockImplementation(() => {
      const child = new EventEmitter();
      queueMicrotask(() => child.emit("close", 0));
      return child;
    });
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await fs.remove(root);
  });

  it("keeps unrelated secrets, global flags and project binaries out of child processes", async () => {
    const local = path.join(cwd, "node_modules", ".bin");
    vi.stubEnv("PATH", [local, ".", "", process.env.PATH].join(path.delimiter));
    vi.stubEnv("DATABASE_URL", "private");
    vi.stubEnv("AWS_SECRET_ACCESS_KEY", "private");
    vi.stubEnv("npm_config_global", "true");
    vi.stubEnv("NODE_OPTIONS", "--trace-warnings");
    vi.stubEnv("NPM_TOKEN", "registry-auth");
    await installDependencies(["react"], [], cwd, "npm");
    const env = spawn.mock.calls[0][2].env;
    expect(env.PATH.split(path.delimiter)).not.toContain(local);
    expect(env.PATH.split(path.delimiter).every(path.isAbsolute)).toBe(true);
    for (const key of [
      "DATABASE_URL",
      "AWS_SECRET_ACCESS_KEY",
      "npm_config_global",
      "NODE_OPTIONS",
    ])
      expect(env).not.toHaveProperty(key);
    expect(env.NPM_TOKEN).toBe("registry-auth");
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

  it.each(managers)(
    "disables scripts for %s and passes package names as arguments",
    async (manager) => {
      await installDependencies(["react@^19"], ["@types/react"], cwd, manager);
      const flags =
        manager === "npm"
          ? ["--ignore-scripts", "--no-audit"]
          : ["--ignore-scripts"];
      expect(spawn).toHaveBeenNthCalledWith(
        1,
        executable(manager),
        ["add", ...flags, "react@^19"],
        expect.objectContaining({ cwd, shell: false }),
      );
      expect(spawn).toHaveBeenNthCalledWith(
        2,
        executable(manager),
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
      executable("yarn"),
      ["add", "--mode=skip-build", "react"],
      expect.anything(),
    );
  });
});
