import { transformSync } from "@babel/core";
import presetTypeScript from "@babel/preset-typescript";
import chalk from "chalk";
import fs from "fs-extra";
import path from "path";

import { Registry, RegistryItem, RegistryItemFile } from "./types";

export interface BuildOptions {
  registry: string;
  output: string;
  cwd?: string;
}

function isTypeScriptFile(filePath: string): boolean {
  return filePath.endsWith(".ts") || filePath.endsWith(".tsx");
}

function toJavaScriptPath(filePath: string): string {
  if (filePath.endsWith(".tsx")) {
    return filePath.slice(0, -4) + ".jsx";
  }

  if (filePath.endsWith(".ts")) {
    return filePath.slice(0, -3) + ".js";
  }

  return filePath;
}

function normalizeGeneratedJavaScriptLayout(content: string): string {
  return (
    content
      .replace(/;(\r?\n)/g, "$1")
      .replace(/(\r?\n){3,}/g, "\n\n")
      .trimEnd() + "\n"
  );
}

async function transpileTypeScriptToJavaScript(
  content: string,
  filePath: string,
): Promise<string> {
  const transformed = transformSync(content, {
    filename: filePath,
    babelrc: false,
    configFile: false,
    comments: true,
    compact: false,
    retainLines: true,
    presets: [
      [
        presetTypeScript,
        {
          allExtensions: true,
          isTSX: filePath.endsWith(".tsx"),
          onlyRemoveTypeImports: true,
        },
      ],
    ],
  });

  if (!transformed?.code) {
    throw new Error(`Failed to transpile TypeScript file: ${filePath}`);
  }

  return normalizeGeneratedJavaScriptLayout(transformed.code);
}

async function buildRegistryFile(
  file: RegistryItemFile,
  cwd: string,
): Promise<RegistryItemFile> {
  if ("variants" in file) {
    const tsFilePath = path.resolve(cwd, file.variants.ts.path);

    if (!(await fs.pathExists(tsFilePath))) {
      throw new Error(`File not found: ${tsFilePath}`);
    }

    const tsContent = await fs.readFile(tsFilePath, "utf-8");
    const jsContent = await transpileTypeScriptToJavaScript(
      tsContent,
      file.variants.ts.path,
    );

    return {
      type: file.type,
      variants: {
        ts: {
          path: file.variants.ts.path,
          content: tsContent,
          target: file.variants.ts.target,
        },
        js: {
          path: file.variants.js.path,
          content: jsContent,
          target: file.variants.js.target,
        },
      },
    };
  }

  const filePath = path.resolve(cwd, file.path);

  if (!(await fs.pathExists(filePath))) {
    throw new Error(`File not found: ${filePath}`);
  }

  const content = await fs.readFile(filePath, "utf-8");

  if (isTypeScriptFile(file.path)) {
    return {
      type: file.type,
      variants: {
        ts: {
          path: file.path,
          content,
          target: file.target,
        },
        js: {
          path: toJavaScriptPath(file.path),
          content: await transpileTypeScriptToJavaScript(content, file.path),
          target: file.target ? toJavaScriptPath(file.target) : undefined,
        },
      },
    };
  }

  return {
    path: file.path,
    content,
    type: file.type,
    target: file.target,
  };
}

export async function buildRegistry(options: BuildOptions): Promise<void> {
  const cwd = options.cwd || process.cwd();
  const registryPath = path.resolve(cwd, options.registry);
  const outputPath = path.resolve(cwd, options.output);

  if (!(await fs.pathExists(registryPath))) {
    throw new Error(`Registry file not found: ${registryPath}`);
  }

  const registry: Registry = await fs.readJson(registryPath);

  if (!registry.items || registry.items.length === 0) {
    console.log(chalk.yellow("No items found in registry"));
    return;
  }

  await fs.ensureDir(outputPath);

  console.log(chalk.blue(`Building ${registry.items.length} hooks...`));

  for (const item of registry.items) {
    if (!item.files || item.files.length === 0) {
      console.log(chalk.yellow(`Skipping ${item.name}: no files`));
      continue;
    }

    const filesWithContent = await Promise.all(
      item.files.map((file) => buildRegistryFile(file, cwd)),
    );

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
    await fs.writeJson(hookOutputPath, hookJson, { spaces: 2 });

    console.log(chalk.green(`✓ Built ${item.name}`));
  }

  console.log(
    chalk.green(`\n✅ Successfully built ${registry.items.length} hooks`),
  );
}
