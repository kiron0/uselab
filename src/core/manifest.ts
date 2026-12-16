import { createHash } from "node:crypto";
import { z } from "zod";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const commit = z.string().regex(/^[a-f0-9]{40}$/);
const checksums = z.strictObject({
  version: z.literal(1),
  index: digest,
  hooks: z
    .record(
      z
        .string()
        .max(128)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
      digest,
    )
    .refine((hooks) => {
      const count = Object.keys(hooks).length;
      return count > 0 && count <= 10000;
    }),
});
const release = checksums.extend({
  commit,
  issuedAt: z.number().int().positive(),
});
export type Release = z.infer<typeof checksums> & {
  commit: string;
  issuedAt?: number;
};

export function parseManifest(input: unknown) {
  const result = release.safeParse(input);
  if (result.success && result.data.issuedAt <= Date.now() + 300_000)
    return result.data;
  throw new Error("Invalid registry manifest");
}

export function parseGithubRef(input: unknown) {
  const result = z
    .object({ object: z.object({ sha: commit, type: z.literal("commit") }) })
    .safeParse(input);
  if (!result.success) throw new Error("Invalid GitHub registry revision");
  return result.data.object.sha;
}

export function parseGithubRelease(input: unknown): Release {
  const result = checksums.extend({ commit }).safeParse(input);
  if (!result.success) throw new Error("Invalid GitHub registry checksums");
  return result.data;
}

export function sha256(data: Uint8Array) {
  return createHash("sha256").update(data).digest("hex");
}
