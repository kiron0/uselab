# uselab CLI

A command-line tool for installing UseKit hooks into your React projects. Simplify your hook installation process with a simple command.

[![npm version](https://img.shields.io/npm/v/uselab.svg)](https://www.npmjs.com/package/uselab)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Installation

```bash
npm install -g uselab
```
or

```bash
npx uselab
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

### Options

- `-y, --yes`: Skip confirmation prompts
- `--overwrite`: Overwrite existing files
- `-c, --cwd <path>`: Specify working directory (default: current directory)

### Examples

```bash
# Install a hook with confirmation prompts
npx uselab@latest add use-network-status

# Install a hook without prompts
npx uselab@latest add use-network-status --yes

# Install a hook and overwrite existing files
npx uselab@latest add use-network-status --overwrite

# Install a hook in a specific directory
npx uselab@latest add use-network-status --cwd /path/to/project
```

### Available commands

```bash
# Initialize uselab in your project
npx uselab@latest init

# Install a hook
npx uselab@latest add <hook-name>

# List available hooks
npx uselab@latest list

# Show help
npx uselab@latest --help
```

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
