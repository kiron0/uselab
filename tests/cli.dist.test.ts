import fs from "fs-extra";
import os from "os";
import path from "path";
import { execFileSync, spawnSync } from "child_process";
import { spawnSync as runManager } from "cross-spawn";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

function runNodeCli(args: string[], cwd: string): void {
  execFileSync(
    process.execPath,
    [path.join(process.cwd(), "dist", "index.js"), ...args],
    {
      cwd,
      stdio: "pipe",
    },
  );
}

describe("compiled cli", () => {
  let tempDir: string;

  beforeAll(() => {
    const build = runManager("npm", ["run", "build"], { encoding: "utf8" });
    if (build.error) throw build.error;
    if (build.status !== 0) throw new Error(build.stderr);
  }, 30000);

  afterEach(async () => {
    if (tempDir) {
      await fs.remove(tempDir);
    }
  });

  it("redacts URLs and terminal controls in argument parser errors", () => {
    for (const args of [
      ["https://example.org/hook.json?token=secret"],
      ["view", "--format", "https://user:secret@example.org/h.json"],
      ["add", "--bad\x1b[2J"],
    ]) {
      const result = spawnSync(
        process.execPath,
        [path.join(process.cwd(), "dist/index.js"), ...args],
        { encoding: "utf8" },
      );
      expect(result.status).toBe(1);
      expect(result.stderr).not.toContain("secret");
      expect(result.stderr).not.toContain("\x1b[2J");
    }
  });

  it.skipIf(process.platform === "win32")(
    "launches an external package manager through the compiled CLI",
    async () => {
      tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "uselab-manager-"));
      const cwd = path.join(tempDir, "project");
      const bin = path.join(tempDir, "bin");
      const local = path.join(cwd, "node_modules", ".bin");
      await fs.outputJson(path.join(cwd, "package.json"), { name: "fixture" });
      await fs.outputJson(path.join(cwd, "input.json"), {
        name: "use-test",
        type: "registry:hook",
        dependencies: ["react"],
        files: [
          { type: "registry:hook", path: "test.js", content: "export {}" },
        ],
      });
      await fs.outputFile(path.join(local, "npm"), "#!/bin/sh\nexit 77\n", {
        mode: 0o755,
      });
      await fs.outputFile(
        path.join(bin, "npm"),
        '#!/bin/sh\nprintf "%s\\n" "$@" > args.txt\n',
        { mode: 0o755 },
      );
      execFileSync(
        process.execPath,
        [
          path.join(process.cwd(), "dist/index.js"),
          "add",
          "input.json",
          "--yes",
        ],
        {
          cwd,
          stdio: "pipe",
          env: {
            ...process.env,
            USELAB_OFFLINE: "0",
            PATH: [local, bin].join(path.delimiter),
          },
        },
      );
      expect(await fs.readFile(path.join(cwd, "args.txt"), "utf8")).toBe(
        "add\n--ignore-scripts\n--no-audit\nreact\n",
      );
    },
  );

  it("builds and installs js hooks correctly through the compiled cli", async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "uselab-dist-cli-"));

    const registryProject = path.join(tempDir, "registry-project");
    const consumerProject = path.join(tempDir, "consumer-project");
    const sourceFilePath = path.join(
      registryProject,
      "registry",
      "hooks",
      "use-socket.ts",
    );
    const registryPath = path.join(registryProject, "registry.json");
    const builtHookPath = path.join(registryProject, "dist", "use-socket.json");

    await fs.ensureDir(path.dirname(sourceFilePath));
    await fs.ensureDir(path.join(consumerProject, "fixtures"));
    await fs.writeJson(path.join(consumerProject, "package.json"), {
      name: "consumer-project",
      version: "1.0.0",
    });
    await fs.writeFile(
      sourceFilePath,
      'import * as React from "react"\n\ninterface Options {\n  enabled?: boolean\n}\n\nexport function useSocket(options: Options = {}) {\n  const [ready, setReady] = React.useState(false)\n\n  React.useEffect(() => {\n    setReady(options.enabled ?? true)\n  }, [options.enabled])\n\n  return { ready }\n}\n',
      "utf8",
    );
    await fs.writeJson(registryPath, {
      name: "local-registry",
      homepage: "https://example.com",
      items: [
        {
          name: "use-socket",
          type: "registry:hook",
          files: [
            {
              path: "registry/hooks/use-socket.ts",
              type: "registry:hook",
            },
          ],
        },
      ],
    });

    runNodeCli(
      ["build", "--registry", "registry.json", "--output", "dist"],
      registryProject,
    );

    const builtHook = await fs.readJson(builtHookPath);
    const jsContent = builtHook.files[0].variants.js.content as string;

    expect(jsContent).not.toContain("interface Options");
    expect(jsContent).toContain('import * as React from "react"');
    expect(jsContent).toContain("return { ready }");

    await fs.copy(
      builtHookPath,
      path.join(consumerProject, "fixtures", "use-socket.json"),
    );

    runNodeCli(
      [
        "add",
        "./fixtures/use-socket.json",
        "--cwd",
        consumerProject,
        "--yes",
        "--js",
      ],
      consumerProject,
    );

    await expect(
      fs.pathExists(path.join(consumerProject, "hooks", "use-socket.js")),
    ).resolves.toBe(true);
    await expect(
      fs.pathExists(
        path.join(
          consumerProject,
          "hooks",
          "registry",
          "hooks",
          "use-socket.js",
        ),
      ),
    ).resolves.toBe(false);
  }, 30000);

  it("continues a batch after a failure, exits nonzero, and keeps stderr separate", async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "uselab-dist-cli-"));
    await fs.writeJson(path.join(tempDir, "package.json"), { name: "fixture" });
    await fs.writeJson(path.join(tempDir, "valid.json"), {
      name: "use-valid",
      type: "registry:hook",
      files: [
        { type: "registry:hook", path: "valid.js", content: "export {}" },
      ],
    });
    const result = spawnSync(
      process.execPath,
      [
        path.join(process.cwd(), "dist/index.js"),
        "add",
        "./missing.json",
        "./valid.json",
        "--yes",
      ],
      { cwd: tempDir, encoding: "utf8" },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Hook file not found");
    expect(result.stdout).toContain("Successfully installed: 1");
    expect(
      await fs.readFile(path.join(tempDir, "hooks/valid.js"), "utf8"),
    ).toBe("export {}");
  });
});
