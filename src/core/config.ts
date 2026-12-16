import { name, version, description } from "../../package.json";

const websiteUrl = "https://usekit.kiron.dev";
const repository = "kiron0/usekit";

export const CLI_CONFIG = {
  name,
  version,
  description,
  packageName: name + "@latest",
  websiteUrl,
  registryUrl: websiteUrl + "/registry/v1",
  githubUrl: "https://raw.githubusercontent.com/" + repository,
  githubRef:
    "https://api.github.com/repos/" + repository + "/git/ref/heads/main",
} as const;
