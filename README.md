# uselab CLI

A simple CLI for adding UseKit hooks to React projects.

[![npm version](https://img.shields.io/npm/v/uselab.svg)](https://www.npmjs.com/package/uselab)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Installation

Requires Node.js 22.18 or later in the 22.x line, or Node.js 24.11 or newer.

```bash
npm install -g uselab
```

Or run it directly:

```bash
npx uselab@latest --help
```

## Upgrading from 1.x

Check your Node version before upgrading. In unattended installs, add `--overwrite` only when you intend to replace changed files. Move external or symlinked output paths into the project and use direct HTTPS addresses for remote hooks. Check the [installation safeguards](#installing-safely) if a package needs install scripts.

## Quick Start

1. Initialize your project:

```bash
npx uselab@latest init
```

2. Add a hook:

```bash
npx uselab@latest add use-network-status
```

3. See available hooks:

```bash
npx uselab@latest list
```

## Common Commands

Add a hook:

```bash
npx uselab@latest add use-battery
```

Force JavaScript:

```bash
npx uselab@latest add use-battery --js
```

Force TypeScript:

```bash
npx uselab@latest add use-battery --ts
```

Preview a hook:

```bash
npx uselab@latest view use-battery
```

Search hooks:

```bash
npx uselab@latest search battery
```

Build registry files:

```bash
npx uselab@latest build --registry registry.json --output dist
```

### Automation

Use JSON output for scripts. An empty list or search returns an empty array.

```bash
npx uselab@latest list --format json --skip-limit
npx uselab@latest search battery --format json
npx uselab@latest view use-battery --format json
```

Use `--yes` to approve package installation without prompting. **Replacing changed files requires separate approval** with `--overwrite` or an interactive confirmation. This includes files shared by multiple hooks. Identical files are left alone. A failed hook sets a nonzero exit status and the batch continues.

### Installing safely

- Review hook code and packages before using them. Installing a hook adds executable source to your project. A valid manifest cannot establish that the code is trustworthy.
- Use a registry name, a local JSON file or a direct HTTPS URL without embedded credentials or redirects. Avoid putting secrets in command arguments, which can appear in shell history. Registry dependencies are fetched by name from UseKit.
- The CLI accepts registry package names with optional tags or simple versions such as `react@^19.0.0`. It asks the detected package manager to skip installation scripts. Some dependencies may need a separate, reviewed build step.
- Run `add` in a trusted project. Package managers can load project configuration and plugins. Install the manager on your system PATH outside the project. The CLI excludes project binaries and forwards selected system, proxy, registry and toolchain settings. For private packages, use standard registry configuration or `NPM_TOKEN`, `NODE_AUTH_TOKEN` or `YARN_NPM_AUTH_TOKEN`. Custom environment variables used by registry configuration may be unavailable.
- Hook destinations must be project subdirectories. Registry builds read JavaScript and TypeScript source files inside the project. Symlinks are rejected along build and install paths. Registry responses and hook manifests are limited to 4 MiB, with 1 MiB per installed source file.
- On failure, the CLI attempts to restore changed hook files and the local manifest and lockfiles for the selected package manager. It skips hook files edited after installation. Avoid concurrent changes to package metadata. Package caches, `node_modules` and parent workspace files may still change.

### Building registries

Use a dedicated output directory inside the project. Builds reject hidden directories, `node_modules`, hard-linked sources, invalid UTF-8 and output names reserved for project metadata. Only matching hook JSON can be replaced. The CLI stages all outputs before replacing files, so a missing source or transpilation error leaves the previous build intact. Each replacement is atomic. A filesystem failure during the final replacements can still leave a partial build.

## How It Works

- `uselab` installs hooks into your project.
- It chooses TypeScript or JavaScript automatically based on your project.
- You can override that choice with `--ts` or `--js`.
- Existing projects stay simple: initialize once, then add hooks as needed.

## Registry and offline use

Each online command that needs the registry checks [UseKit's current manifest](https://usekit.kiron.dev/registry/v1/manifest.json) once. It uses the same release for the index, selected hooks and their registry dependencies. Newly deployed hooks appear on the next command without a CLI update.

The CLI checks each file against its SHA-256 hash, including cached files. If a download fails or the hash differs, the CLI requests the same file from the exact [UseKit GitHub](https://github.com/kiron0/usekit) commit recorded in the manifest. If the website is unavailable, it uses the last cached manifest. With an empty cache, it resolves the UseKit `main` branch once and fetches checksums and files from that specific commit.

The CLI trusts UseKit and its GitHub repository over HTTPS. Checksums detect corrupt or mismatched files. They cannot protect against a compromised source that also replaces the checksums.

The CLI stores verified public downloads in `$XDG_CACHE_HOME/uselab/v1` or `~/.cache/uselab/v1`. Unchanged files are reused across releases. Use `USELAB_NO_CACHE=1` to bypass the disk cache.

With the CLI already installed, warm the cache before going offline.

```bash
uselab list --skip-limit
uselab view use-battery
USELAB_OFFLINE=1 uselab add use-battery
```

Offline mode requires all selected hooks and registry dependencies to be cached. It refuses direct URLs and package-manager installs. Local hook JSON and explicit URLs are outside the managed registry and never enter its cache.

### Adding a hook to UseKit

Register the hook in `registry/hooks.ts` in the UseKit repository. Run `bun run build:registry` there and commit the generated `public/k` downloads and `public/registry/v1/checksums.json` alongside the hook. Deploy UseKit as usual. Its build generates the live manifest automatically.

## Configuration

Running `init` creates a `uselab.json` file in your project root:

```json
{
  "hooks": "src/hooks"
}
```

By default, hooks go to:

- `src/hooks/` if your project has a `src` folder
- `hooks/` otherwise

## Development

Install the locked dependencies with `bun install --frozen-lockfile`.

- `bun run lint` checks TypeScript source, tests and `eslint.config.mts`. Warnings fail the check.
- `bun run lint:fix` applies available ESLint fixes.
- `bun run check` runs linting, TypeScript checks and tests, including the compiled CLI smoke test.

ESLint uses Babel to parse TypeScript. The TypeScript compiler checks undefined names and unused declarations. Prettier handles formatting.

Use `bun audit` to check dependency advisories and `npm pack --dry-run` to inspect the publishable files. The npm `prepublishOnly` script runs the checks again before publishing.

## CI and releases

Pull requests and pushes to `main` run checks on Linux with Node 22, 24 and 26 and on macOS and Windows with Node 24. CI also audits dependencies and tests the packed CLI in a clean project.

After CI passes on a push to `main`, the Release workflow creates a GitHub release for the version in `package.json` if it is missing. You can also run Release manually on `main`. The workflow tags the verified commit as `v<version>` and refuses to move an existing tag. It uses the matching `## [version]` section of `CHANGELOG.md` when available and otherwise generates notes through GitHub. Publishing to npm remains a separate step.

## Documentation

For full docs and the hook registry:

- https://usekit.kiron.dev/docs/cli
- https://usekit.kiron.dev
