<div align="center">

<img src="https://usekit.kiron.dev/apple-touch-icon.png" alt="" width="96" height="96">

# uselab

Add React hooks to your project as files you own.<br>
Pick from more than 170 [useKit](https://usekit.kiron.dev) hooks, and uselab copies the source into your hooks folder, in TypeScript or JavaScript.

[Website](https://usekit.kiron.dev) · [Browse hooks](https://usekit.kiron.dev/docs/hooks) · [CLI guide](https://usekit.kiron.dev/docs/cli) · [Changelog](https://usekit.kiron.dev/docs/changelog)

[![npm version](https://img.shields.io/npm/v/uselab.svg)](https://www.npmjs.com/package/uselab)
[![MIT license](https://img.shields.io/npm/l/uselab.svg)](https://opensource.org/licenses/MIT)

</div>

## Quick start

You need Node.js 22.18 or later in the 22.x line, or 24.11 or newer. Run these next to your `package.json`:

```bash
npx uselab@latest init
npx uselab@latest add use-battery
```

```text
Hook "use-battery" installed successfully! (1 files changed)
Track the battery status of a user's device with useBattery.
import { useBattery } from "./src/hooks/use-battery"
```

The hook is now a normal file in your project. Read it, change it, and commit it like the rest of your code.

## Look before you add

Search by word, then read the source before anything is written to your project.

```bash
npx uselab@latest search network
npx uselab@latest view use-network-status
```

## And the rest

| Feature                      | Details                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| **TypeScript or JavaScript** | Detected from your project. Use `--ts` or `--js` to choose                          |
| **Keeps your edits**         | A file you changed is replaced only if you confirm or pass `--overwrite`            |
| **Installs what's needed**   | Adds the packages a hook depends on with your own package manager                   |
| **Always current**           | New hooks appear without updating the CLI                                           |
| **Checked downloads**        | Every file from useKit must match its SHA-256 hash                                  |
| **Works offline**            | Hooks you have already fetched can be added without a connection                    |
| **Your own hooks**           | Add from a local JSON file or an HTTPS URL, and build a registry with `build`       |
| **Scripts**                  | JSON output for `list`, `search` and `view`, and an exit code that reports failures |

## Commands

| Command                  | What it does                                   |
| ------------------------ | ---------------------------------------------- |
| `uselab init`            | Create or update `uselab.json`                 |
| `uselab add <hooks...>`  | Add one or more hooks                          |
| `uselab view <hooks...>` | Show the source of a hook before you add it    |
| `uselab list`            | List the available hooks                       |
| `uselab search [query]`  | Find hooks by word                             |
| `uselab build`           | Build registry files from a registry JSON file |

Run any command with `--help` to see all of its options. For the shorter `uselab` command, install it with `npm install -g uselab`.

### Options for `add`

| Option         | Default            | Purpose                                                      |
| -------------- | ------------------ | ------------------------------------------------------------ |
| `--ts`, `--js` | Detected           | Choose the language                                          |
| `-p`, `--path` | From `uselab.json` | Put the hook in another folder                               |
| `-y`, `--yes`  | Off                | Install packages without asking. Does not replace your files |
| `--overwrite`  | Off                | Replace files that differ                                    |
| `-c`, `--cwd`  | The current folder | Run in another project                                       |

## Settings

`init` creates `uselab.json` in your project root:

```json
{
  "hooks": "src/hooks"
}
```

The default is `src/hooks` if your project has a `src` folder, and `hooks` if not.

| Variable            | Purpose                                                         |
| ------------------- | --------------------------------------------------------------- |
| `USELAB_OFFLINE=1`  | Use only cached hooks. Packages and direct URLs are not fetched |
| `USELAB_NO_CACHE=1` | Skip the cache in `~/.cache/uselab/v1`                          |

To prepare for working offline, run `uselab list --skip-limit` and `uselab view` for each hook you want while you are connected.

## Good to know

- Adding a hook puts code in your project, so review it first, above all when it comes from a URL.
- Hashes catch damaged or mismatched files. They cannot protect you if the source itself is compromised.
- Packages are installed with their install scripts turned off. A package that needs one has to be built separately.
- Hooks must go in a folder inside your project. Symlinks are refused.
- If an install fails, uselab tries to restore your hook files, `package.json` and lockfile. `node_modules` may still change.

Coming from 1.x? Read [Upgrading to 2.0](https://usekit.kiron.dev/docs/cli#upgrading-to-20) before you update your scripts: `--yes` no longer replaces changed files.

## Links

[Website](https://usekit.kiron.dev) · [CLI guide](https://usekit.kiron.dev/docs/cli) · [Report a bug](https://github.com/kiron0/usekit/issues) · [MIT license](https://opensource.org/licenses/MIT)
