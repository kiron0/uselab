import { z } from "zod";

const label = z
  .string()
  .max(4096)
  .regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]*$/u);
const filePath = label.min(1).max(1024);
const hookName = z
  .string()
  .max(128)
  .regex(/^(?:[a-z][a-zA-Z0-9]*|[a-z0-9]+(?:-[a-z0-9]+)*)$/);
const packageSpec = label.max(256);

export const registryItemTypeSchema = z.enum([
  "registry:hook",
  "registry:example",
]);

export const registryFileLanguageSchema = z.enum(["ts", "js"]);

export const registryItemFileVariantSchema = z.object({
  path: filePath,
  content: z.string().optional(),
  target: filePath.optional(),
});

export const registryItemFileLegacySchema = z.object({
  path: filePath,
  content: z.string().optional(),
  type: registryItemTypeSchema,
  target: filePath.optional(),
});

export const registryItemFileVariantsSchema = z.object({
  type: registryItemTypeSchema,
  variants: z.object({
    ts: registryItemFileVariantSchema,
    js: registryItemFileVariantSchema,
  }),
});

export const registryItemFileSchema = z.union([
  registryItemFileLegacySchema,
  registryItemFileVariantsSchema,
]);

export const registryItemSchema = z.object({
  title: label.optional(),
  name: z.string(),
  description: label.optional(),
  type: registryItemTypeSchema,
  dependencies: z.array(packageSpec).max(128).optional(),
  devDependencies: z.array(packageSpec).max(128).optional(),
  registryDependencies: z.array(hookName).max(128).optional(),
  files: z.array(registryItemFileSchema).max(256).optional(),
});

export const hookSchema = registryItemSchema.extend({ name: hookName });
export const registryIndexSchema = z.object({
  items: z
    .array(hookSchema.pick({ name: true, title: true, description: true }))
    .max(10000),
});
export type HookSummary = z.infer<typeof registryIndexSchema>["items"][number];

export const registrySchema = z.object({
  name: z.string(),
  homepage: z.string(),
  // Stop at the first invalid item instead of retaining errors for every
  // nested file and dependency in a malformed build.
  items: z
    .array(z.unknown())
    .max(10000)
    .transform((items, ctx) => {
      const parsed: RegistryItem[] = [];
      for (const [index, item] of items.entries()) {
        const result = registryItemSchema.safeParse(item);
        if (!result.success) {
          ctx.addIssue({
            code: "custom",
            path: [index, ...result.error.issues[0].path],
            message: "Invalid registry item",
          });
          return z.NEVER;
        }
        parsed.push(result.data);
      }
      return parsed;
    }),
});

export type RegistryItem = z.infer<typeof registryItemSchema>;
export type Registry = z.infer<typeof registrySchema>;
export type RegistryFileLanguage = z.infer<typeof registryFileLanguageSchema>;
export type RegistryItemFile = z.infer<typeof registryItemFileSchema>;
export type RegistryItemFileVariant = z.infer<
  typeof registryItemFileVariantSchema
>;

export interface Config {
  hooks?: string;
  rootDir?: string;
  registry?: string;
}

export interface InstallOptions {
  hook: string;
  yes?: boolean;
  overwrite?: boolean;
  cwd?: string;
  path?: string;
  lang?: RegistryFileLanguage;
}

export interface AddCommandOptions {
  cwd?: string;
  yes?: boolean;
  overwrite?: boolean;
  path?: string;
  js?: boolean;
  ts?: boolean;
}

export interface InitCommandOptions {
  cwd?: string;
  yes?: boolean;
  path?: string;
}

export interface ListCommandOptions {
  query?: string;
  limit?: string | number;
  offset?: string | number;
  skipLimit?: boolean;
  format?: string;
}

export type SearchCommandOptions = ListCommandOptions;

export interface ViewCommandOptions {
  format?: string;
}

export interface BuildCommandOptions {
  cwd?: string;
  registry?: string;
  output?: string;
}
