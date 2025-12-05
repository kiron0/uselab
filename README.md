# uselab CLI

A command-line tool for installing UseKit hooks into your React projects. Simplify your hook installation process with a simple command.

[![npm version](https://img.shields.io/npm/v/uselab.svg)](https://www.npmjs.com/package/uselab)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Installation

```bash
npm install -g uselab
# or run directly without install
npx uselab@latest --help
```

## Usage

### Initialize uselab in your project

```bash
npx uselab@latest init
```

This will create a `uselab.json` configuration file in your project root and set up the hooks directory.

### Install a hook

```bash
npx uselab@latest add use-network-status
```

This will:
1. Fetch the hook from the UseKit registry
2. Install it to your hooks directory
3. Install any required dependencies
4. Create the hooks directory if it doesn't exist

### List available hooks

```bash
npx uselab@latest list
```

Shows popular hooks and directs you to the registry for the complete list.

Displays the UseKit registry URL where you can browse all available hooks.

### Build registry files

If you contribute hooks, build per-hook registry JSON files from a registry source:

```bash
npx uselab@latest build --registry registry.json --output dist
```

## Command reference

Global:
- `-v, --version` — show version
- `-h, --help` — show help

`add [hook]` — Add a hook to your project
- `[hook]` accepts kebab-case or camelCase (e.g., `use-network-status`, `useNetworkStatus`, `useToggle`)
- `-y, --yes` — skip confirmation prompts (implies overwrite when files exist)
- `--overwrite` — overwrite existing hook files if they already exist
- `-c, --cwd <path>` — working directory (default: current cwd)
- Examples:
  - `npx uselab@latest add use-network-status`
  - `npx uselab@latest add useToggle --yes`
  - `npx uselab@latest add use-counter --overwrite`
  - `npx uselab@latest add use-network-status --cwd /path/to/project`

`init` — Initialize configuration
- `-c, --cwd <path>` — working directory (default: current cwd)
- Behavior: creates/updates `uselab.json`; determines hooks dir (`src/hooks` if `src` exists, otherwise `hooks/`); requires `package.json` in cwd
- Examples:
  - `npx uselab@latest init`
  - `npx uselab@latest init --cwd /path/to/project`

`list` — List available hooks
- `-c, --cwd <path>` — working directory (default: current cwd)
- Behavior: fetches registry index from `https://usekit.kiron.dev`; prints name/title/description
- Examples:
  - `npx uselab@latest list`
  - `npx uselab@latest list --cwd /path/to/project`

`build` — Build registry files from a registry JSON
- `-r, --registry <path>` — required: input registry JSON
- `-o, --output <path>` — required: output directory
- `-c, --cwd <path>` — optional working directory (default: current cwd)
- Behavior: reads registry JSON, validates entries, emits per-hook JSON files
- Examples:
  - `npx uselab@latest build --registry registry.json --output dist`
  - `npx uselab@latest build --registry registry.json --output dist --cwd /path/to/project`

## Configuration

The CLI creates a `uselab.json` file in your project root:

```json
{
  "hooksDir": "src/hooks"
}
```

### Hooks Directory

By default, hooks are installed to:
- `src/hooks/` if a `src` directory exists
- `hooks/` in the project root otherwise

You can customize this in the `uselab.json` configuration file.

## Available Hooks

Visit [usekit.kiron.dev](https://usekit.kiron.dev) to browse all available hooks.

## Features

- 🚀 **Simple Installation**: Install hooks with a single command
- 📁 **Smart Directory Detection**: Automatically detects project structure
- 🔒 **Safe**: Includes validation and confirmation prompts
- ⚡ **Fast**: Direct registry integration
- 🛠️ **Flexible**: Supports various project structures
- 📦 **Dependency Management**: Automatically installs required dependencies
