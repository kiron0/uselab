import fs from "fs-extra";
import path from "path";

const packageName = "uselab";
const packageVersion = "1.0.0";

function getPackageVersion(): string {
  try {
    const packageJsonPath = path.join(__dirname, "..", "package.json");
    if (fs.existsSync(packageJsonPath)) {
      const packageJson = fs.readJsonSync(packageJsonPath);
      return packageJson.version || packageVersion;
    }
  } catch {}

  try {
    const packageJsonPath = require.resolve(`${packageName}/package.json`);
    const packageJson = fs.readJsonSync(packageJsonPath);
    return packageJson.version || packageVersion;
  } catch {
    return packageVersion;
  }
}

export const CLI_CONFIG = {
  name: packageName,
  version: getPackageVersion(),
  description: "CLI tool for installing UseKit hooks",
  packageName: `${packageName}@latest`,
  registryUrl: "https://usekit.kiron.dev",
  registryFallbackUrl: "https://usekit.vercel.app",
} as const;
