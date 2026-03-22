# uselab CLI

A command-line tool for installing UseKit hooks into your React projects. Simplify your hook installation process with a simple command.

[![npm version](https://img.shields.io/npm/v/uselab.svg)](https://www.npmjs.com/package/uselab)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Installation

Requires Node.js 20 or newer.

```bash
npm install -g uselab
```

Or run directly without installation:

```bash
npx uselab@latest --help
```

## Quick Start

1. **Initialize your project:**
   ```bash
   npx uselab@latest init
   ```

2. **Install a hook:**
   ```bash
   npx uselab@latest add use-network-status
   ```

3. **View available hooks:**
   ```bash
   npx uselab@latest list
   ```

## Commands

- `add` - Install hooks from registry, URL, or local file path
- `init` - Initialize uselab configuration in your project
- `view` - Preview hook details before installing
- `list` - List all available hooks with filtering and pagination
- `search` - Search hooks in the registry
- `build` - Build registry files

## Configuration

The CLI creates a `uselab.json` file in your project root when you run `init`:

```json
{
  "hooks": "src/hooks"
}
```

By default, hooks are installed to:
- `src/hooks/` if a `src` directory exists
- `hooks/` in the project root otherwise

## Available Hooks

Visit [usekit.kiron.dev](https://usekit.kiron.dev) to browse all available hooks.

## Documentation

For detailed documentation, command options, examples, and more, visit:

**https://usekit.kiron.dev/docs/cli**

## Development

```bash
npm run check
```

## License

MIT
