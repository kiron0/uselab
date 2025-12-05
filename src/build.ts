import path from "path";
import chalk from "chalk";
import fs from "fs-extra";

import { Registry, RegistryItem } from "./types";

export interface BuildOptions {
  registry: string;
  output: string;
  cwd?: string;
}

/**
 * Builds individual hook JSON files from a registry JSON file.
 * Reads the registry, loads file contents, and generates individual JSON files for each hook.
 */
export async function buildRegistry(options: BuildOptions): Promise<void> {
  const cwd = options.cwd || process.cwd();
  const registryPath = path.resolve(cwd, options.registry);
  const outputPath = path.resolve(cwd, options.output);

  // Check if registry file exists
  if (!(await fs.pathExists(registryPath))) {
    throw new Error(`Registry file not found: ${registryPath}`);
  }

  // Read registry JSON
  const registry: Registry = await fs.readJson(registryPath);

  if (!registry.items || registry.items.length === 0) {
    console.log(chalk.yellow("No items found in registry"));
    return;
  }

  // Ensure output directory exists
  await fs.ensureDir(outputPath);

  console.log(chalk.blue(`Building ${registry.items.length} hooks...`));

  // Process each item
  for (const item of registry.items) {
    if (!item.files || item.files.length === 0) {
      console.log(chalk.yellow(`Skipping ${item.name}: no files`));
      continue;
    }

    // Read file contents
    const filesWithContent = await Promise.all(
      item.files.map(async (file) => {
        const filePath = path.resolve(cwd, file.path);

        if (!(await fs.pathExists(filePath))) {
          throw new Error(`File not found: ${filePath}`);
        }

        const content = await fs.readFile(filePath, "utf-8");

        return {
          path: file.path,
          content,
          type: file.type,
          target: file.target,
        };
      }),
    );

    // Create hook JSON object
    const hookJson: RegistryItem & { $schema?: string } = {
      $schema: "https://ui.shadcn.com/schema/registry-item.json",
      name: item.name,
      type: item.type,
      title: item.title,
      description: item.description,
      dependencies: item.dependencies,
      devDependencies: item.devDependencies,
      registryDependencies: item.registryDependencies,
      files: filesWithContent,
    };

    // Write individual hook JSON file
    const hookOutputPath = path.join(outputPath, `${item.name}.json`);
    await fs.writeJson(hookOutputPath, hookJson, { spaces: 2 });

    console.log(chalk.green(`✓ Built ${item.name}`));
  }

  console.log(
    chalk.green(`\n✅ Successfully built ${registry.items.length} hooks`),
  );
}
