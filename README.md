# uselab CLI

A simple CLI for adding UseKit hooks to React projects.

[![npm version](https://img.shields.io/npm/v/uselab.svg)](https://www.npmjs.com/package/uselab)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Installation

Requires Node.js 20 or newer.

```bash
npm install -g uselab
```

Or run it directly:

```bash
npx uselab@latest --help
```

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

## Documentation

For full docs and the hook registry:

- https://usekit.kiron.dev/docs/cli
- https://usekit.kiron.dev
