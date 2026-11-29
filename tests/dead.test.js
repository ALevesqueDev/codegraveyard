import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDead, parseModule, blankComments, entryPoints, isConventional, packageOf, countLines, peersOf } from '../src/dead.js';

/** A small project full of traps: only the truly dead code may be reported. */
const project = () => ({
  pkg: {
    main: 'src/index.js',
    bin: { tool: './bin/tool.js' },
    scripts: { build: 'node tools/build.mjs', lint: 'eslint .' },
    dependencies: { react: '1', lodash: '1', 'left-pad': '1', '@types/node': '1', dayjs: '1', 'babel-plugin-x': '1' },
  },
  files: new Map([
    ['package.json', '{}'],
    ['src/index.js', "import { used, alsoUsed } from './utils.js';\nimport api from './api';\nimport * as all from './everything';\nimport React from 'react';\nimport merge from 'lodash/merge';\nimport('./lazy.js');\nnavigator.serviceWorker.register('/sw.js');"],
    ['src/utils.js', 'export function used() {}\nexport const alsoUsed = 1;\nexport function neverUsed() {}\nexport const helper = 2;\nexport function callsHelper() { return helper; }\n// export function commented() {}'],
    ['src/api.ts', 'export default function api() {}\nexport type Unused = string;\nexport interface User { id: number }\nconst u: User = { id: 1 };'],
    ['src/everything.js', 'export const a = 1;\nexport const b = 2;'],
    ['src/lazy.js', 'export const lazy = true;'],
    ['src/old-feature.js', "import { used } from './utils.js';\nexport const legacy = used();"],
    ['src/orphan.ts', 'export const nobody = 1;'],
    ['src/utils.test.js', "import { used } from './utils.js';"],
    ['src/sw.js', 'self.addEventListener("fetch", () => {});'],
    ['vite.config.js', 'export default {};'],
    ['bin/tool.js', "require('../src/cli-helper');"],
    ['src/cli-helper.js', 'module.exports = { run() {} };'],
    ['tools/build.mjs', "import 'dayjs';"],
    ['pages/about.jsx', 'export default function About() {}'],
    ['index.html', '<script type="module" src="/src/widget.js"></script>'],
    ['src/widget.js', 'console.log(1);'],
    ['.babelrc', '{ "plugins": ["babel-plugin-x"] }'],
  ]),
});

test('finds dead files, dead exports and unused dependencies, and nothing else', () => {
  const found = findDead(project()).map((f) => `${f.kind}:${f.path}:${f.name}`).sort();
  assert.deepEqual(found, [
    'dependency:package.json:left-pad',
    'export:src/api.ts:Unused',
    'export:src/utils.js:callsHelper', // exported, never imported, never called: dead (helper lives through it... but only through it)
    'export:src/utils.js:neverUsed',
    'file:src/old-feature.js:old-feature.js',
    'file:src/orphan.ts:orphan.ts',
  ]);
});

test('exports used only inside their own file are alive (only the export keyword is extra)', () => {
  const names = findDead(project()).filter((f) => f.kind === 'export').map((f) => f.name);
  assert.ok(!names.includes('helper'));
  assert.ok(!names.includes('User'));
});

test('a dead file reports its line count, a dead export its line', () => {
  const found = findDead(project());
  assert.equal(found.find((f) => f.name === 'orphan.ts').size, 1);
  assert.equal(found.find((f) => f.name === 'neverUsed').line, 3);
});

test('parsing: every import and export form', () => {
  const m = parseModule(`
import def, { a, b as c, type T } from './x';
import * as ns from './ns';
import './side';
export { d as e } from './y';
export * from './z';
const r = require('./r');
export async function f() {}
export class K {}
export default function Main() {}
const g = 1, h = 2;
export { g, h as hh };
`);
  assert.deepEqual(m.imports.map((i) => [i.spec, i.names]), [
    ['./x', ['default', 'a', 'b', 'T']], ['./ns', '*'], ['./side', []], ['./y', ['d']], ['./z', '*'], ['./r', '*'],
  ]);
  assert.deepEqual(m.exports.map((e) => e.name), ['f', 'K', 'default', 'g', 'hh']);
  assert.equal(m.commonjs, false);
  assert.equal(parseModule('module.exports = {}').commonjs, true);
});

test('comments are blanked without moving line numbers', () => {
  const code = '/* a\nb */ x\nconst url = "http://example.com"; // note';
  const blank = blankComments(code);
  assert.equal(blank.split('\n').length, 3);
  assert.ok(blank.includes('http://example.com'));
  assert.ok(!blank.includes('note'));
});

test('entry points, conventions and package names', () => {
  assert.deepEqual([...entryPoints({ main: './lib/a.js', exports: { '.': { import: './esm/a.mjs' } }, scripts: { s: 'tsx scripts/run.ts --flag' } })].sort(), ['esm/a.mjs', 'lib/a.js', 'scripts/run.ts']);
  for (const path of ['src/a.test.ts', 'vite.config.ts', 'app/page.tsx', 'scripts/x.js', 'src/index.ts', '.eslintrc.cjs']) assert.ok(isConventional(path), path);
  assert.ok(!isConventional('src/lib/helpers.ts'));
  assert.equal(packageOf('@scope/pkg/sub'), '@scope/pkg');
  assert.equal(packageOf('lodash/merge'), 'lodash');
});

test('a dependency a living package needs as a peer is alive (react-dom in a Next.js app)', () => {
  const nextApp = (lock) => ({
    pkg: { scripts: { dev: 'next dev' }, dependencies: { next: '15', react: '19', 'react-dom': '19', 'chart.js': '4' }, devDependencies: { '@testing-library/react': '16' } },
    files: new Map([
      ['package.json', '{}'],
      ['app/page.tsx', "import { useState } from 'react';\nexport default function Page() {}"],
      ...(lock ? [['package-lock.json', JSON.stringify(lock)]] : []),
    ]),
  });
  const deadDeps = (project) => findDead(project).filter((f) => f.kind === 'dependency').map((f) => f.name);

  // Without a lockfile, the built-in table knows Next.js renders with react-dom.
  assert.deepEqual(deadDeps(nextApp(null)), ['chart.js']);
  // With one, the real peer dependencies are read: here a dev tool needs chart.js too.
  const lock = { lockfileVersion: 3, packages: { 'node_modules/@testing-library/react': { peerDependencies: { 'chart.js': '*' } } } };
  assert.deepEqual(deadDeps(nextApp(lock)), []);
  assert.deepEqual(peersOf('not json').get('next'), ['react', 'react-dom']);
});

test('line counts ignore the newline at the end of the file', () => {
  assert.equal(countLines('a\nb\n'), 2);
  assert.equal(countLines('a\nb'), 2);
  assert.equal(countLines(''), 0);
});
