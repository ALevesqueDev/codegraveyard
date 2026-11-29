/**
 * `codegraveyard --demo`: a throwaway repository with a real git history (two years, three
 * authors) where some code quietly died along the way. Try the tool anywhere, and take
 * screenshots that show no real code.
 */
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Each commit: [author, date, message, { path: content }] (null content deletes nothing; files only grow). */
const HISTORY = [
  ['Ada Lovelace', '2024-02-12T10:00:00Z', 'feat: shop skeleton', {
    'package.json': JSON.stringify({ name: 'demo-shop', main: 'src/index.js', scripts: { start: 'node src/index.js' }, dependencies: { express: '^4.19.0', moment: '^2.29.0', lodash: '^4.17.0' } }, null, 2),
    'src/index.js': "import express from 'express';\nimport { listProducts } from './products.js';\nimport { formatPrice } from './utils/format.js';\n\nconst app = express();\napp.get('/products', (req, res) => res.json(listProducts().map((p) => ({ ...p, price: formatPrice(p.cents) }))));\napp.listen(3000);\n",
    'src/products.js': "export function listProducts() {\n  return [{ id: 1, name: 'Lamp', cents: 4900 }];\n}\n\nexport function findProduct(id) {\n  return listProducts().find((p) => p.id === id);\n}\n",
    'src/utils/format.js': "export function formatPrice(cents) {\n  return `$${(cents / 100).toFixed(2)}`;\n}\n\nexport function formatDate(date) {\n  return date.toISOString().slice(0, 10);\n}\n",
  }],
  ['Grace Hopper', '2024-06-03T14:20:00Z', 'feat: legacy XML export for the old ERP', {
    'src/legacy/xml-export.js': "import { listProducts } from '../products.js';\n\nexport function toXml() {\n  return listProducts().map((p) => `<product id=\"${p.id}\">${p.name}</product>`).join('');\n}\n\nexport function escapeXml(text) {\n  return text.replace(/[<>&]/g, '');\n}\n\n// The ERP was retired in 2025. Nobody removed this.\n",
    'src/legacy/soap-client.js': "export class SoapClient {\n  constructor(url) {\n    this.url = url;\n  }\n\n  call(action) {\n    return fetch(this.url, { method: 'POST', body: action });\n  }\n}\n",
  }],
  ['Linus Byte', '2024-11-18T09:45:00Z', 'feat: discount codes', {
    'src/discounts.js': "export const CODES = { WELCOME10: 0.1 };\n\nexport function applyDiscount(cents, code) {\n  return Math.round(cents * (1 - (CODES[code] ?? 0)));\n}\n\nexport function isValidCode(code) {\n  return code in CODES;\n}\n",
    'src/index.js': "import express from 'express';\nimport { listProducts } from './products.js';\nimport { formatPrice } from './utils/format.js';\nimport { applyDiscount } from './discounts.js';\n\nconst app = express();\napp.get('/products', (req, res) => res.json(listProducts().map((p) => ({ ...p, price: formatPrice(applyDiscount(p.cents, req.query.code)) }))));\napp.listen(3000);\n",
  }],
  ['Ada Lovelace', '2025-04-07T16:10:00Z', 'feat: holiday banner (temporary!)', {
    'src/holiday-banner.js': "export function bannerText(date = new Date()) {\n  return date.getMonth() === 11 ? 'Happy holidays! 🎄' : '';\n}\n",
    'src/utils/dates.js': "import moment from 'moment';\n\nexport function daysUntil(date) {\n  return moment(date).diff(moment(), 'days');\n}\n",
  }],
  ['Grace Hopper', '2025-09-22T11:30:00Z', 'feat: product search', {
    'src/search.js': "import { listProducts } from './products.js';\n\nexport function search(query) {\n  return listProducts().filter((p) => p.name.toLowerCase().includes(query.toLowerCase()));\n}\n\nexport function highlight(text, query) {\n  return text.replace(query, `**${query}**`);\n}\n",
    'src/index.js': "import express from 'express';\nimport { listProducts } from './products.js';\nimport { formatPrice } from './utils/format.js';\nimport { applyDiscount } from './discounts.js';\nimport { search } from './search.js';\n\nconst app = express();\napp.get('/products', (req, res) => res.json(listProducts().map((p) => ({ ...p, price: formatPrice(applyDiscount(p.cents, req.query.code)) }))));\napp.get('/search', (req, res) => res.json(search(req.query.q ?? '')));\napp.listen(3000);\n",
  }],
  ['Linus Byte', '2026-08-14T13:05:00Z', 'test: discounts', {
    'tests/discounts.test.js': "import { applyDiscount } from '../src/discounts.js';\n\nif (applyDiscount(1000, 'WELCOME10') !== 900) throw new Error('discount');\n",
  }],
];

/** Build the demo repository in a new temporary folder; returns its path. */
export async function createDemoRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'codegraveyard-demo-'));
  const git = (args, env = {}) => run('git', ['-C', dir, ...args], { env: { ...process.env, ...env }, windowsHide: true });
  try {
    await git(['init', '-q']);
    for (const [author, date, message, files] of HISTORY) {
      for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), content);
      }
      await git(['add', '-A']);
      const email = `${author.split(' ')[0].toLowerCase()}@example.com`;
      await git(['-c', `user.name=${author}`, '-c', `user.email=${email}`, 'commit', '-q', '-m', message], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
    }
    return dir;
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}
