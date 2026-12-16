import { transformSync, type PluginObject } from "@babel/core";
import presetTypeScript from "@babel/preset-typescript";
import chalk from "chalk";
import {
  inspectPath,
  readJson,
  readText,
  validateSourceName,
  writeAtomic,
  MAX_JSON_BYTES,
  MAX_FILE_BYTES,
} from "./files";
import { validatePackageSpec } from "./utils";
import path from "path";

import { RegistryItem, RegistryItemFile, registrySchema } from "./types";

export interface BuildOptions {
  registry: string;
  output: string;
  cwd?: string;
}

function toJavaScriptPath(filePath: string): string {
  return filePath.replace(/\.([mc]?)ts(x?)$/, ".$1js$2");
}

async function readSource(cwd: string, source: string) {
  validateSourceName(source, "source path");
  const file = path.resolve(cwd, source);
  if (!(await inspectPath(cwd, file)))
    throw new Error("File not found: " + file);
  return readText(file);
}

// Babel's extension rewrite maps TSX to JS. This registry emits JSX.
const rewriteImports: PluginObject = {
  visitor: {
    StringLiteral({ node, key, parentPath }) {
      if (
        key === "source" &&
        (parentPath.isImportDeclaration() ||
          parentPath.isExportNamedDeclaration() ||
          parentPath.isExportAllDeclaration() ||
          parentPath.isImportExpression()) &&
        /^\.\.?\//.test(node.value)
      ) {
        node.value = toJavaScriptPath(node.value);
      }
    },
  },
};

function transpileTypeScriptToJavaScript(
  content: string,
  filePath: string,
): string {
  let transformed;
  try {
    transformed = transformSync(content, {
      filename: filePath,
      babelrc: false,
      configFile: false,
      inputSourceMap: false,
      browserslistConfigFile: false,
      comments: true,
      compact: false,
      retainLines: true,
      plugins: [() => rewriteImports],
      presets: [
        [
          presetTypeScript,
          {
            onlyRemoveTypeImports: false,
          },
        ],
      ],
    });
  } catch (error) {
    // Babel syntax errors contain a code frame that can expose source in CI logs.
    const loc = (error as { loc?: { line: number; column: number } })?.loc;
    const position = loc
      ? " at line " + loc.line + ", column " + (loc.column + 1)
      : "";
    throw new Error(
      "Failed to transpile TypeScript file " + filePath + position,
    );
  }
  if (transformed?.code == null) {
    throw new Error(`Failed to transpile TypeScript file: ${filePath}`);
  }

  // Reformatting whitespace with a regex also changes multiline template values.
  return transformed.code.trimEnd() + "\n";
}

async function buildRegistryFile(
  file: RegistryItemFile,
  cwd: string,
): Promise<RegistryItemFile> {
  const source = "variants" in file ? file.variants.ts : file;
  const content = await readSource(cwd, source.path);
  if (source.target) validateSourceName(source.target, "hook target path");
  const jsPath = toJavaScriptPath(source.path);
  if (jsPath === source.path) {
    if ("variants" in file) throw new Error("Expected a TypeScript variant");
    return { ...file, content };
  }
  const js =
    "variants" in file
      ? file.variants.js
      : {
          path: jsPath,
          target: source.target && toJavaScriptPath(source.target),
        };
  validateSourceName(js.path, "JavaScript variant path");
  if (js.target) validateSourceName(js.target, "hook target path");
  const generated = transpileTypeScriptToJavaScript(content, source.path);
  if (Buffer.byteLength(generated) > MAX_FILE_BYTES)
    throw new Error("Generated JavaScript exceeds file size limit");
  return {
    type: file.type,
    variants: {
      ts: { path: source.path, target: source.target, content },
      js: { path: js.path, target: js.target, content: generated },
    },
  };
}

export async function buildRegistry(options: BuildOptions): Promise<void> {
  const cwd = path.resolve(options.cwd || process.cwd());
  const registryPath = path.resolve(cwd, options.registry);
  const outputPath = path.resolve(cwd, options.output);

  if (!(await inspectPath(cwd, registryPath))) {
    throw new Error(`Registry file not found: ${registryPath}`);
  }

  const registryResult = registrySchema.safeParse(await readJson(registryPath));

  if (!registryResult.success) {
    throw new Error(
      "Invalid registry format at " +
        registryResult.error.issues[0].path.join("."),
    );
  }

  const registry = registryResult.data;

  if (!registry.items || registry.items.length === 0) {
    console.log(chalk.yellow("No items found in registry"));
    return;
  }

  if (outputPath !== cwd) await inspectPath(cwd, outputPath, true);
  const names = new Set<string>();
  for (const item of registry.items) {
    if (
      item.name.length > 128 ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.name)
    ) {
      throw new Error("Invalid registry item name. Names must use kebab-case.");
    }
    if (names.has(item.name))
      throw new Error("Duplicate registry item: " + item.name);
    names.add(item.name);
    for (const spec of [
      ...(item.dependencies ?? []),
      ...(item.devDependencies ?? []),
    ])
      validatePackageSpec(spec);
    const out = path.join(outputPath, item.name + ".json");
    if (
      [
        registryPath,
        path.join(cwd, "package.json"),
        path.join(cwd, "uselab.json"),
      ].some((file) => file.toLowerCase() === out.toLowerCase())
    )
      throw new Error("Output would replace project metadata");
    await inspectPath(cwd, out);
  }

  console.log(chalk.blue("Building " + registry.items.length + " hooks..."));
  let builtCount = 0;
  for (const item of registry.items) {
    if (!item.files || item.files.length === 0) {
      console.log(chalk.yellow(`Skipping ${item.name}: no files`));
      continue;
    }

    const filesWithContent: RegistryItemFile[] = [];
    let bytes = 0;
    for (const file of item.files) {
      const built = await buildRegistryFile(file, cwd);
      bytes += Buffer.byteLength(JSON.stringify(built));
      if (bytes > MAX_JSON_BYTES) throw new Error("Built hook exceeds 4 MiB");
      filesWithContent.push(built);
    }

    const hookJson: RegistryItem & { $schema?: string } = {
      $schema: "https://usekit.vercel.app/schema/registry-item.json",
      name: item.name,
      type: item.type,
      title: item.title,
      description: item.description,
      dependencies: item.dependencies,
      devDependencies: item.devDependencies,
      registryDependencies: item.registryDependencies,
      files: filesWithContent,
    };

    const hookOutputPath = path.join(outputPath, `${item.name}.json`);
    const json = JSON.stringify(hookJson, null, 2) + "\n";
    if (Buffer.byteLength(json) > MAX_JSON_BYTES)
      throw new Error("Built hook exceeds 4 MiB");
    await writeAtomic(cwd, hookOutputPath, json, true);
    builtCount++;

    console.log(chalk.green(`✓ Built ${item.name}`));
  }

  console.log(chalk.green(`\n✅ Successfully built ${builtCount} hooks`));
}
