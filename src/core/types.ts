import { z } from "zod";

export const registryItemTypeSchema = z.enum([
  "registry:hook",
  "registry:example",
]);

export const registryFileLanguageSchema = z.enum(["ts", "js"]);

export const registryItemFileVariantSchema = z.object({
  path: z.string(),
  content: z.string().optional(),
  target: z.string().optional(),
});

export const registryItemFileLegacySchema = z.object({
  path: z.string(),
  content: z.string().optional(),
  type: registryItemTypeSchema,
  target: z.string().optional(),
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
  title: z.string().optional(),
  name: z.string(),
  description: z.string().optional(),
  type: registryItemTypeSchema,
  dependencies: z.array(z.string()).optional(),
  devDependencies: z.array(z.string()).optional(),
  registryDependencies: z.array(z.string()).optional(),
  files: z.array(registryItemFileSchema).optional(),
});

export const registrySchema = z.object({
  name: z.string(),
  homepage: z.string(),
  items: z.array(registryItemSchema),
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
  cwd?: string;
  json?: boolean;
  all?: boolean;
  type?: string;
  limit?: string | number;
  page?: string | number;
}

export interface SearchCommandOptions {
  cwd?: string;
  json?: boolean;
  type?: string;
  limit?: string | number;
  page?: string | number;
}

export interface ViewCommandOptions {
  cwd?: string;
  json?: boolean;
  js?: boolean;
  ts?: boolean;
}

export interface BuildCommandOptions {
  cwd?: string;
  registry?: string;
  output?: string;
}
