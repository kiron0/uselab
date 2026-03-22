import fs from "fs-extra";
import path from "path";

const packageName = "uselab";
const fallbackPackageVersion = process.env.npm_package_version || "0.0.0";

function getPackageVersion(): string {
  try {
    const packageJsonPath = path.join(__dirname, "..", "package.json");
    if (fs.existsSync(packageJsonPath)) {
      const packageJson = fs.readJsonSync(packageJsonPath);
      return packageJson.version || fallbackPackageVersion;
    }
  } catch {}

  try {
    const packageJsonPath = require.resolve(`${packageName}/package.json`);
    const packageJson = fs.readJsonSync(packageJsonPath);
    return packageJson.version || fallbackPackageVersion;
  } catch {
    return fallbackPackageVersion;
  }
}

export const CLI_CONFIG = {
  name: packageName,
  version: getPackageVersion(),
  description: "CLI tool for installing UseKit hooks",
  packageName: `${packageName}@latest`,
  registryUrl: "https://usekit.vercel.app",
  registryFallbackUrl: "https://usekit.vercel.app",
} as const;
