import { lstat, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { inspectPath, MAX_JSON_BYTES, readBytes, writeAtomic } from "./files";

function trusted(stat: import("node:fs").Stats) {
  return (
    !process.getuid || (stat.uid === process.getuid() && !(stat.mode & 0o022))
  );
}

function defaultDirectory() {
  if (process.env.USELAB_NO_CACHE === "1") return false;
  const base = process.env.XDG_CACHE_HOME;
  return path.join(
    base && path.isAbsolute(base) ? base : path.join(os.homedir(), ".cache"),
    "uselab",
    "v1",
  );
}

export class RegistryCache {
  constructor(
    private readonly directory: string | false = defaultDirectory(),
  ) {}

  private async file(name: string) {
    if (!this.directory || !/^(?:manifest|[a-f0-9]{64})$/.test(name)) return;
    // Offline mode trusts the cached manifest itself, including its hashes.
    const dirs = [this.directory];
    if (path.basename(this.directory) === "v1")
      dirs.unshift(path.dirname(this.directory));
    for (const dir of dirs) {
      const stat = await lstat(dir).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== "ENOENT") throw e;
      });
      if (stat && (!stat.isDirectory() || !trusted(stat))) return;
    }
    return path.join(this.directory, name + ".json");
  }

  async read(name: string) {
    try {
      const file = await this.file(name);
      if (!file || !this.directory) return;
      const stat = await inspectPath(this.directory, file);
      if (!stat || !trusted(stat) || stat.nlink !== 1) return;
      return await readBytes(file, MAX_JSON_BYTES, stat);
    } catch {
      return;
    }
  }

  async write(name: string, bytes: Buffer) {
    try {
      const file = await this.file(name);
      if (file && this.directory) {
        await mkdir(this.directory, { recursive: true, mode: 0o700 });
        await writeAtomic(this.directory, file, bytes, true, 0o600);
      }
    } catch {
      // The verified download remains usable when the cache is read-only.
    }
  }
}
