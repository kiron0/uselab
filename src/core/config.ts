import { name, version, description } from "../../package.json";

export const CLI_CONFIG = {
  name,
  version,
  description,
  packageName: name + "@latest",
  registryUrl: "https://usekit.kiron.dev",
} as const;
