#!/usr/bin/env node
/**
 * codegraveyard — find the dead code in your project, and give it a proper burial.
 * Usage: npx github:ALevesqueDev/codegraveyard [--repo <folder>] [--ci] [--json] [--port 4949]
 */
import { spawn } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { digRepository } from '../src/project.js';
import { createApp } from '../src/server.js';
import { createDemoRepo } from '../src/demo.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const { values: args } = parseArgs({
  options: {
    repo: { type: 'string', default: '.' },
    port: { type: 'string', default: '4949' },
    'no-open': { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    ci: { type: 'boolean', default: false },
    demo: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
    version: { type: 'boolean', short: 'v', default: false },
  },
});

if (args.help) {
  console.log(`codegraveyard ${version}

Find the dead code in a JavaScript or TypeScript project: files nothing imports, exports nothing
uses, and dependencies nothing needs. Each one gets a tombstone with its birth date and author.

Options:
  --repo <folder>  Repository to dig (default: the current folder)
  --port <n>       Port for the graveyard page (default 4949; the next free one is used if busy)
  --no-open        Don't open the browser
  --ci             Print the report and exit with code 1 if there is dead code (for CI)
  --json           Print the graves as JSON and exit
  --demo           Dig a made-up project with a two-year history
  -v, --version    Print the version`);
  process.exit(0);
}
if (args.version) {
  console.log(version);
  process.exit(0);
}

const day = (time) => new Date(time).toISOString().slice(0, 10);

/** "1 file", "2 files": the count with its word in the right number. */
const count = (n, word, plural = `${word}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? word : plural}`;

/** A plain-text report, one line per grave. */
function report({ name, graves, stats }) {
  if (!graves.length) return `\n  No dead code found in ${name}. Everything is alive. 🌱\n`;
  const lines = [`\n  ⚰  ${count(stats.graves, 'grave')} in ${name}: ${count(stats.files, 'file')} (${count(stats.deadLines, 'line')}), ${count(stats.exports, 'export')}, ${count(stats.dependencies, 'dependency', 'dependencies')}\n`];
  for (const g of graves) {
    const what = g.kind === 'file' ? g.path : g.kind === 'export' ? `${g.name}  ${g.path}:${g.line}` : `${g.name}${g.buriedWith ? `  (only used by ${g.buriedWith.join(', ')})` : ''}`;
    lines.push(`  ${g.kind.toUpperCase().padEnd(11)}${what.padEnd(48)} born ${day(g.born)} · ${g.author}`);
  }
  return `${lines.join('\n')}\n`;
}

function openBrowser(url) {
  const [command, params] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(command, params, { detached: true, stdio: 'ignore' }).on('error', () => console.log(`  Open ${url} in your browser.`)).unref();
}

try {
  let dir = resolve(args.repo);
  let name = null;
  if (args.demo) {
    dir = await createDemoRepo();
    name = 'demo-shop';
    // The demo repository is temporary: delete it when the command ends.
    const cleanUp = () => rmSync(dir, { recursive: true, force: true });
    process.on('exit', cleanUp);
    process.on('SIGINT', () => process.exit(0)).on('SIGTERM', () => process.exit(0));
  }
  const load = async () => {
    const result = await digRepository(dir);
    return name ? { ...result, name } : result;
  };

  if (args.json) {
    console.log(JSON.stringify(await load(), null, 2));
  } else if (args.ci) {
    const result = await load();
    console.log(report(result));
    process.exitCode = result.graves.length ? 1 : 0;
  } else {
    console.log(`\n  codegraveyard ${version}`);
    const { listen } = await createApp(async () => {
      const result = await load();
      console.log(report(result));
      return result;
    });
    const port = await listen(Number(args.port) || 4949);
    const url = `http://localhost:${port}`;
    console.log(`  Visit the graveyard at ${url}  (Ctrl+C to stop)\n`);
    if (!args['no-open']) openBrowser(url);
  }
} catch (error) {
  console.error(`\n  ${error.message}\n`);
  process.exit(2);
}
