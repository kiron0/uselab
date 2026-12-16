import { randomUUID } from "node:crypto";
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

export function validateSourceName(name: string, label: string) {
  const parts = name.replace(/\\/g, "/").replace(/^\.\//, "").split("/");
  if (
    !/\.(?:[jt]sx?|[mc][jt]s)$/.test(name) ||
    parts.some(
      (part) =>
        !part ||
        part.startsWith(".") ||
        /[. ]$/.test(part) ||
        /[<>:"|?*\p{Cc}\p{Cf}]/u.test(part) ||
        /^(?:node_modules$|(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$))/i.test(
          part,
        ),
    )
  ) {
    throw new Error(
      "Invalid " +
        label +
        ": expected a relative JavaScript or TypeScript file path.",
    );
  }
}

// Check every component, including dangling links and the destination itself.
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

export async function readText(file: string, limit = MAX_FILE_BYTES) {
  const stat = await fs.stat(file);
  if (!stat.isFile() || stat.size > limit)
    throw new Error("Expected a regular file within the size limit: " + file);
  return fs.readFile(file, "utf8");
}

export async function readJson(file: string): Promise<unknown> {
  const text = await readText(file, MAX_JSON_BYTES);
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new SyntaxError("Invalid JSON in " + path.basename(file));
  }
}

// A same-directory rename replaces the entry without truncating a linked file.
// For new files link() fails if another writer created the destination first.
export async function writeAtomic(
  root: string,
  file: string,
  data: string | Buffer,
  replace: boolean,
  mode?: number,
) {
  const existing = await inspectPath(root, file);
  const dir = path.dirname(file);
  await fs.ensureDir(dir);
  const temp = path.join(dir, ".uselab-" + randomUUID());
  const handle = await fs.promises.open(
    temp,
    "wx",
    mode ?? (existing ? existing.mode & 0o777 : 0o666),
  );
  try {
    try {
      await handle.writeFile(data);
    } finally {
      await handle.close();
    }
    if (replace) await fs.rename(temp, file);
    else await fs.link(temp, file);
  } finally {
    await fs.unlink(temp).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}
