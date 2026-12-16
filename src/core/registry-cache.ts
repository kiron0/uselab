import { lstat, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { inspectPath, MAX_JSON_BYTES, writeAtomic } from "./files";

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
    if (!this.directory) return;
    const stat = await lstat(this.directory).catch(
      (e: NodeJS.ErrnoException) => {
        if (e.code !== "ENOENT") throw e;
      },
    );
    if (stat && !stat.isDirectory()) return;
    return path.join(this.directory, name + ".json");
  }

  async read(name: string) {
    try {
      const file = await this.file(name);
      if (!file || !this.directory) return;
      const stat = await inspectPath(this.directory, file);
      if (!stat || stat.size > MAX_JSON_BYTES) return;
      return await readFile(file);
    } catch {
      return;
    }
  }

  async write(name: string, bytes: Buffer) {
    try {
      const file = await this.file(name);
      if (file && this.directory)
        await writeAtomic(this.directory, file, bytes, true, 0o600);
    } catch {}
  }
}
