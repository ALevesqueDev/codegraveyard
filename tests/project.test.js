import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDemoRepo } from '../src/demo.js';
import { digRepository } from '../src/project.js';
import { createApp } from '../src/server.js';

const BIN = fileURLToPath(new URL('../bin/codegraveyard.js', import.meta.url));
let demo;
let result;
let app;
let port;

/** Raw HTTP request, so the test controls the Host and Origin headers. */
const call = (path, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
  const req = request({ host: '127.0.0.1', port, path, method, headers: { Host: `localhost:${port}`, ...headers } }, (res) => {
    let body = '';
    res.on('data', (chunk) => { body += chunk; });
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
  });
  req.on('error', reject);
  req.end();
});

before(async () => {
  demo = await createDemoRepo();
  result = await digRepository(demo);
  app = await createApp(async () => result);
  port = await app.listen(49490);
});
after(() => {
  app.server.close();
  rmSync(demo, { recursive: true, force: true });
});

test('digs the demo: every planted grave, nothing else', () => {
  assert.deepEqual(result.graves.map((g) => `${g.kind}:${g.name}`).sort(), [
    'dependency:lodash', 'dependency:moment',
    'export:findProduct', 'export:formatDate', 'export:highlight', 'export:isValidCode',
    'file:dates.js', 'file:holiday-banner.js', 'file:soap-client.js', 'file:xml-export.js',
  ]);
  assert.deepEqual(result.graves.find((g) => g.name === 'moment').buriedWith, ['src/utils/dates.js']);
});

test('dates and authors come from git: file births, and git blame for exports', () => {
  const soap = result.graves.find((g) => g.name === 'soap-client.js');
  assert.equal(new Date(soap.born).toISOString().slice(0, 10), '2024-06-03');
  assert.equal(soap.author, 'Grace Hopper');
  const isValid = result.graves.find((g) => g.name === 'isValidCode');
  assert.equal(new Date(isValid.born).toISOString().slice(0, 10), '2024-11-18');
  assert.equal(isValid.author, 'Linus Byte');
  // Oldest first.
  assert.deepEqual(result.graves.map((g) => g.born), [...result.graves.map((g) => g.born)].sort((a, b) => a - b));
  assert.equal(result.stats.deadLines, result.graves.filter((g) => g.kind === 'file').reduce((s, g) => s + g.size, 0));
});

test('server: serves the graves, refuses other hosts and cross-site digs', async () => {
  assert.equal(JSON.parse((await call('/api/graves')).body).stats.graves, 10);
  assert.match((await call('/')).headers['content-security-policy'], /default-src 'self'/);
  assert.equal((await call('/api/graves', { headers: { Host: 'evil.example' } })).status, 421);
  assert.equal((await call('/api/dig', { method: 'POST', headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await call('/..%2Fpackage.json')).status, 403);
});

test('--ci fails when there is dead code, and passes on a clean project', () => {
  const dirty = spawnSync(process.execPath, [BIN, '--repo', demo, '--ci'], { encoding: 'utf8' });
  assert.equal(dirty.status, 1);
  assert.match(dirty.stdout, /10 graves/);

  const clean = mkdtempSync(join(tmpdir(), 'codegraveyard-clean-'));
  try {
    const git = (...args) => execFileSync('git', ['-C', clean, '-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', ...args], { stdio: 'pipe' });
    git('init', '-q');
    writeFileSync(join(clean, 'package.json'), JSON.stringify({ main: 'index.js' }));
    writeFileSync(join(clean, 'index.js'), "import { add } from './math.js';\nconsole.log(add(1, 2));\n");
    writeFileSync(join(clean, 'math.js'), 'export const add = (a, b) => a + b;\n');
    git('add', '.');
    git('commit', '-qm', 'clean');
    const ok = spawnSync(process.execPath, [BIN, '--repo', clean, '--ci'], { encoding: 'utf8' });
    assert.equal(ok.status, 0);
    assert.match(ok.stdout, /No dead code/);
  } finally {
    rmSync(clean, { recursive: true, force: true });
  }
});

test('outside a repository: a clear error and exit code 2', () => {
  const dir = mkdtempSync(join(tmpdir(), 'codegraveyard-none-'));
  try {
    const run = spawnSync(process.execPath, [BIN, '--repo', dir, '--ci'], { encoding: 'utf8' });
    assert.equal(run.status, 2);
    assert.match(run.stderr, /not inside a git repository/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
