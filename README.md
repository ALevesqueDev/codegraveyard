<div align="center">

# codegraveyard

### Every project has dead code. Pay it a visit.

codegraveyard finds the files nothing imports, the exports nothing uses and the dependencies nothing needs,<br>
then lays each one to rest under a tombstone, with **its birth date and its author, straight from git**.

```bash
npx github:ALevesqueDev/codegraveyard
```

[![CI](https://github.com/ALevesqueDev/codegraveyard/actions/workflows/ci.yml/badge.svg)](https://github.com/ALevesqueDev/codegraveyard/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-f4ecc8?labelColor=0b1026)](LICENSE)
![Dependencies: 0](https://img.shields.io/badge/dependencies-0-6f8f5a?labelColor=0b1026)
![Read-only](https://img.shields.io/badge/deletes-nothing-9aa3b5?labelColor=0b1026)

<img src="docs/graveyard.jpg" alt="A graveyard at night under a full moon: tombstones for dead files, crosses for dead exports, tall stones for unused dependencies; the epitaph of the moment package explains it was only used by a dead file and how to uninstall it" width="100%">

<sub>The graveyard of <code>codegraveyard --demo</code>, a made-up shop with two years of history.</sub>

</div>

## Why

Dead code is not harmless. It is read, searched, updated in refactors, scanned for vulnerabilities, shipped in bundles and installed in every `npm ci`. Nobody deletes it, because nobody is sure it is dead.

codegraveyard makes sure, and tells you its story:

> **Here lies `soap-client.js`**, 9 lines, written by Grace Hopper 2 years ago.
> No file imports it, no script runs it, no page loads it.

## What it finds

| Grave | What is dead | How you bury it |
| --- | --- | --- |
| 🪦 **Tombstone** | A file no other file imports, no script runs and no page loads | `git rm` it |
| ✝️ **Cross** | An export no file imports, and its own file never uses | Delete it |
| 🗿 **Tall stone** | A dependency in `package.json` no code imports and no script or config mentions | `npm uninstall` it |

A dependency used **only by dead files** is dead too: it is buried with them.

The oldest graves stand at the back, under the moon; moss grows on stones older than a year. Click a grave to read its epitaph and copy the command that buries it. Prefer a table? Use **List view**.

## Quick start

You need [Node.js](https://nodejs.org/) **20.12 or newer** and [git](https://git-scm.com/). Run it inside a JavaScript or TypeScript repository:

```bash
cd my-project
npx github:ALevesqueDev/codegraveyard
```

Expected output (the report also prints in the terminal):

```
  codegraveyard 1.0.0

  ⚰  10 graves in demo-shop: 4 files (28 lines), 4 exports, 2 dependencies

  EXPORT     findProduct  src/products.js:5                   born 2024-02-12 · Ada Lovelace
  DEPENDENCY moment  (only used by src/utils/dates.js)        born 2024-02-12 · Ada Lovelace
  FILE       src/legacy/soap-client.js                        born 2024-06-03 · Grace Hopper
  ...

  Visit the graveyard at http://localhost:4949  (Ctrl+C to stop)
```

No dead code? You get a quiet hill and a sprout: everything is alive. 🌱

**Just curious?** `npx github:ALevesqueDev/codegraveyard --demo` digs a made-up shop with a real two-year git history.

### Keep it clean in CI

`--ci` prints the report and exits with code **1** when there is dead code, **0** when there is none:

```yaml
# .github/workflows/dead-code.yml
name: Dead code
on: [pull_request]
jobs:
  graveyard:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # the full history gives every grave its real birth date
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npx github:ALevesqueDev/codegraveyard --ci
```

codegraveyard digs itself: [its own CI](.github/workflows/ci.yml) runs `--ci` on this repository at every push.

### Options

| Option | What it does |
| --- | --- |
| `--repo <folder>` | Dig another repository (default: the current folder) |
| `--ci` | Print the report; exit code 1 if there is dead code (for CI) |
| `--json` | Print every grave (kind, path, line, birth, author) as JSON |
| `--port <n>` | Page port (default 4949; the next free one is used if busy) |
| `--no-open` | Don't open the browser |
| `--demo` | Dig a made-up project |

Exit codes: `0` no dead code (or the page was opened), `1` dead code found with `--ci`, `2` an error (not a git repository...).

## How it decides

The rule is: **better to miss a dead file than to bury a living one.** So these are never reported:

- **Entry points** from `package.json`: `main`, `module`, `browser`, `bin`, `exports`, and every file a script runs (`node scripts/seed.js`).
- **Files tools load by convention:** tests (`*.test.*`, `*.spec.*`, `tests/`), configs (`*.config.*`, `.eslintrc.*`), stories, framework routes (`pages/`, `app/`, `routes/`), `bin/`, `scripts/`, `public/`, migrations, and the usual entry files (`index`, `main`, `app`, `server`).
- **Files referenced by name** anywhere: a service worker registered with `'/sw.js'`, a `<script src="app.js">` in an HTML page.
- **Exports of entry points**, which are a public API, and exports of modules imported with `import * as` or `require()`, where the used names cannot be known.
- **An export its own file still uses.** The `export` keyword is unneeded, but the code is alive.
- **A dependency mentioned by a script or a config file** (a Babel plugin, an ESLint preset, a CLI run by `npm run`).
- **A dependency another living package needs as a peer.** Next.js renders with `react-dom` although no file of yours imports it. The peers are read from `package-lock.json`, with a built-in list for Next.js, Gatsby, Remix and React Native when there is no lockfile.

Imports are resolved like bundlers do: extensions, `index` files, TypeScript's `.js` imports of `.ts` files, and the `@/` and `~/` aliases.

Then git tells each grave's story: the first commit of each file in one pass over `git log`, and `git blame` for the exact line of each export and dependency.

## Privacy and safety

- **Read-only, always.** codegraveyard never deletes, moves or edits anything. It shows you the command; you decide.
- **Your code never leaves your computer.** The page is served from `127.0.0.1` only, with no account, analytics or network request.
- **No command injection.** git is started with an argument list, never through a shell.
- **Protected from other websites.** The local server rejects foreign `Host` headers (DNS rebinding) and cross-site requests (CSRF), and sends a strict Content Security Policy. Every name is displayed as text, never as HTML.

## Development

```bash
git clone https://github.com/ALevesqueDev/codegraveyard.git
cd codegraveyard
npm start -- --demo
npm test
```

Expected `npm test` output (end of the report):

```
ℹ tests 13
ℹ suites 0
ℹ pass 13
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

The tests run the detector on a project full of traps (entry points, tests, configs, routes, a service worker, CommonJS, `import *`, a Babel plugin), dig a real temporary git repository with dated commits by three authors, check `git blame` dates, the server's security checks, and the `--ci` exit codes.

There is **no `.env` file** and nothing to configure. If you ever add one, never commit it (it is in `.gitignore`).

### Project structure

```
codegraveyard/
├── bin/codegraveyard.js  # The command: options, terminal report, --ci, opening the browser
├── src/
│   ├── dead.js           # The detector: imports, exports, entry points, conventions
│   ├── project.js        # Reads the repository; dates every grave with git log and git blame
│   ├── server.js         # Local server (127.0.0.1) with security checks
│   └── demo.js           # The made-up repository behind --demo
├── public/               # The graveyard page
└── tests/                # node:test suites
```

## Troubleshooting

| Problem | Cause and fix |
| --- | --- |
| "is not inside a git repository" | Run it inside a repository, or pass `--repo /path/to/repo` |
| A living file is reported | It is loaded in a way codegraveyard cannot see (a path built at runtime, a plugin system). Open an issue with the pattern: the rule should learn it |
| Every grave was "born" on the same day | Your CI checkout is shallow: use `fetch-depth: 0` |
| A dependency used by a CLI is reported | Mention it in a `package.json` script, or move it to `devDependencies` (only `dependencies` are checked) |
| `SyntaxError` or `parseArgs` errors at start | Node.js is older than 20.12. Install a current version |

## Limits

- JavaScript and TypeScript only (`.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`).
- Imports are found with patterns, not a full parser: an import built from a variable (`import(\`./pages/${name}\`)`) is not seen, so files loaded that way may be reported. Check before you bury.
- An export used only by dead files is not reported until those files are buried (run it again after).
- Monorepos are dug as one project; aliases other than `@/` and `~/` are not resolved.

## More tools

Free and open source, like this one.

| Tool | What it does |
| --- | --- |
| [**hotspots**](https://github.com/ALevesqueDev/hotspots) | Find where the bugs of tomorrow live: a heat map of your code from its git history |
| [**rewind**](https://github.com/ALevesqueDev/rewind) | Watch any file in your git history write itself, then export it as a GIF |
| [**codemetro**](https://github.com/ALevesqueDev/codemetro) | Your codebase as a metro map, interactive or as an SVG poster |
| [**Repopolis**](https://github.com/ALevesqueDev/repopolis) | Fly through any GitHub repository as a 3D city at night |
| [**Unlocate**](https://github.com/ALevesqueDev/unlocate) | See what your photos reveal (GPS location, date, device), then remove it |

## License

[MIT](LICENSE) © André Levesque

If codegraveyard buried some dead code for you, a ⭐ helps other people find it.
