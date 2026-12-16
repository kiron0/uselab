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
- Hook destinations must be project subdirectories. Registry builds read JavaScript and TypeScript source files inside the project. Symlinks are rejected along build and install paths. Registry responses and hook manifests are limited to 4 MiB, with 1 MiB per installed source file.
- On failure, the CLI attempts to restore changed hook files and the local manifest and lockfiles for the selected package manager. Package caches, `node_modules` and parent workspace files may still change.

## How It Works

- `uselab` installs hooks into your project.
- It chooses TypeScript or JavaScript automatically based on your project.
- You can override that choice with `--ts` or `--js`.
- Existing projects stay simple: initialize once, then add hooks as needed.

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

Install the locked dependencies with `bun install --frozen-lockfile`. Run `bun run check` for type checks, tests and a compiled CLI smoke test. Use `bun audit` to check dependency advisories and `npm pack --dry-run` to inspect the publishable files.

## Documentation

For full docs and the hook registry:

- https://usekit.kiron.dev/docs/cli
- https://usekit.kiron.dev
