import { randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import path from "node:path";
import fs from "fs-extra";

export const MAX_JSON_BYTES = 4 * 1024 * 1024;
export const MAX_FILE_BYTES = 1024 * 1024;

export function assertWithin(root: string, target: string, label: string) {
  const relative = path.relative(root, target);
  if (
    !relative ||
    path.isAbsolute(relative) ||
    relative.split(path.sep)[0] === ".."
  ) {
    throw new Error("Invalid " + label + ". Path must stay within " + root);
  }
  return relative;
}

export function isUnsafePathPart(part: string) {
  return (
    !part ||
    part.startsWith(".") ||
    /[. ]$/.test(part) ||
    /[<>:"|?*\\/\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(part) ||
    /^(?:node_modules$|(?:con|prn|aux|nul|com[\d¹²³]|lpt[\d¹²³])(?:\.|$))/i.test(
      part,
    )
  );
}

export function validateSourceName(name: string, label: string) {
  const parts = name.replace(/\\/g, "/").replace(/^\.\//, "").split("/");
  if (!/\.(?:[jt]sx?|[mc][jt]s)$/.test(name) || parts.some(isUnsafePathPart)) {
    throw new Error(
      "Invalid " +
        label +
        ": expected a relative JavaScript or TypeScript file path.",
    );
  }
}

export async function inspectPath(
  root: string,
  target: string,
  directory = false,
) {
  const relative = assertWithin(root, target, "project path");
  const parts = relative.split(path.sep);
  let current = path.resolve(root);
  for (const [i, part] of parts.entries()) {
    current = path.join(current, part);
    const stat = await fs
      .lstat(current)
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
    if (!stat) return;
    if (stat.isSymbolicLink())
      throw new Error("Refusing symbolic link: " + current);
    if (directory || i !== parts.length - 1) {
      if (!stat.isDirectory())
        throw new Error("Expected directory: " + current);
    } else {
      if (!stat.isFile()) throw new Error("Expected regular file: " + current);
      return stat;
    }
  }
}

// Read from the checked file descriptor. A path-based stat followed by
// readFile would follow a swapped symlink or read past the size limit.
export async function readBytes(file: string, limit: number, expected?: Stats) {
  const before = expected ?? (await fs.lstat(file));
  if (!before.isFile() || before.size > limit)
    throw new Error("Expected a regular file within the size limit: " + file);
  const handle = await fs.promises.open(
    file,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await handle.stat();
    if (
      !stat.isFile() ||
      stat.dev !== before.dev ||
      stat.ino !== before.ino ||
      stat.size !== before.size
    )
      throw new Error("File changed before reading: " + file);
    const bytes = Buffer.allocUnsafe(stat.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(
        bytes,
        offset,
        bytes.length - offset,
      );
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== stat.size)
      throw new Error("File changed while reading: " + file);
    return bytes.subarray(0, offset);
  } finally {
    await handle.close();
  }
}

export async function readText(
  file: string,
  limit = MAX_FILE_BYTES,
  expected?: Stats,
) {
  const bytes = await readBytes(file, limit, expected);
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new Error("Invalid UTF-8 in " + path.basename(file));
  }
}

export async function readJson(file: string): Promise<unknown> {
  const text = await readText(file, MAX_JSON_BYTES);
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new SyntaxError("Invalid JSON in " + path.basename(file));
  }
}

export async function stageFile(
  root: string,
  file: string,
  data: string | Buffer,
  existing: Stats | undefined,
  mode?: number,
) {
  const dir = path.dirname(file);
  await fs.ensureDir(dir);
  if (dir !== path.resolve(root)) await inspectPath(root, dir, true);
  const temp = path.join(dir, ".uselab-" + randomUUID());
  const permissions = mode ?? (existing && existing.mode & 0o777);
  const handle = await fs.promises.open(temp, "wx", permissions ?? 0o666);
  let moved = false;
  async function discard() {
    if (moved) return;
    await fs.unlink(temp).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
  try {
    try {
      await handle.writeFile(data);
      if (permissions !== undefined) await handle.chmod(permissions);
    } finally {
      await handle.close();
    }
  } catch (error) {
    await discard();
    throw error;
  }
  async function commit() {
    const current = await inspectPath(root, file);
    if (existing) {
      if (
        !current ||
        existing.ino !== current.ino ||
        existing.dev !== current.dev ||
        existing.ctimeMs !== current.ctimeMs
      )
        throw new Error("File changed before replacement: " + file);
      await fs.rename(temp, file);
      moved = true;
    } else await fs.link(temp, file);
  }
  return { commit, discard };
}

export async function writeAtomic(
  root: string,
  file: string,
  data: string | Buffer,
  replace: boolean,
  mode?: number,
) {
  const existing = await inspectPath(root, file);
  const staged = await stageFile(
    root,
    file,
    data,
    replace ? existing : undefined,
    mode,
  );
  try {
    await staged.commit();
  } finally {
    await staged.discard();
  }
}
