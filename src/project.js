/**
 * Read a git repository and give each piece of dead code its story: who wrote it, and when.
 * git is always started with an argument list (never a shell), and nothing is ever written.
 */
import { execFile } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { findDead } from './dead.js';

const run = promisify(execFile);
const git = async (root, args) => (await run('git', ['-C', root, ...args], { maxBuffer: 512 * 1024 * 1024, windowsHide: true })).stdout;
const TEXT = /\.(m?[jt]sx?|cjs|cts|json|html?|vue|svelte|ya?ml|toml)$|(^|\/)\.[\w-]*rc$/i;
const SKIP = /(^|\/)(node_modules|vendor|dist|build|coverage|\.next|\.nuxt|out)\//;
const MAX_BYTES = 512 * 1024;
const MAX_BLAMED = 300;

export async function repoRoot(dir) {
  try {
    return (await git(dir, ['rev-parse', '--show-toplevel'])).trim();
  } catch {
    throw new Error(`${dir} is not inside a git repository. Run codegraveyard in a repository, or pass --repo <folder>.`);
  }
}

/** Read the text files git tracks. @returns {Promise<{ files: Map<string, string>, pkg: object|null }>} */
export async function readProject(root) {
  const paths = (await git(root, ['ls-files', '-z'])).split('\0').filter((p) => p && TEXT.test(p) && !SKIP.test(p) && !/\.min\.js$/.test(p));
  const files = new Map();
  for (const path of paths) {
    const info = await stat(join(root, path)).catch(() => null);
    if (info?.isFile() && info.size <= MAX_BYTES) files.set(path, await readFile(join(root, path), 'utf8'));
  }
  let pkg = null;
  try {
    pkg = files.has('package.json') ? JSON.parse(files.get('package.json')) : null;
  } catch {
    pkg = null; // a broken package.json: analyse the code anyway
  }
  return { files, pkg };
}

/** First and last commit of every file, from a single pass over the log. */
async function fileDates(root) {
  const dates = new Map();
  const log = await git(root, ['log', '--format=%x1e%aI%x1f%an', '--name-only', '--no-renames']);
  for (const chunk of log.split('\x1e').filter(Boolean)) {
    const [header, ...names] = chunk.split('\n');
    const [date, author] = header.split('\x1f');
    for (const path of names.filter(Boolean)) {
      const entry = dates.get(path);
      // The log runs newest first: the first sighting is the last change, the last sighting the birth.
      if (!entry) dates.set(path, { born: date, bornBy: author, touched: date, touchedBy: author });
      else Object.assign(entry, { born: date, bornBy: author });
    }
  }
  return dates;
}

/** Who wrote each line of a file, and when (`git blame`). */
async function blame(root, path) {
  const lines = new Map();
  const out = await git(root, ['blame', '--line-porcelain', '--', path]).catch(() => '');
  let current = {};
  for (const line of out.split('\n')) {
    const header = line.match(/^[0-9a-f]{40} \d+ (\d+)/);
    if (header) current = { line: Number(header[1]) };
    else if (line.startsWith('author ')) current.author = line.slice(7);
    else if (line.startsWith('author-time ')) current.time = Number(line.slice(12)) * 1000;
    else if (line.startsWith('\t')) lines.set(current.line, current);
  }
  return lines;
}

/**
 * Find the dead code of a repository and date every grave.
 * @returns {Promise<{ name: string, graves: object[], stats: object }>}
 */
export async function digRepository(dir) {
  const root = await repoRoot(dir);
  const project = await readProject(root);
  return { name: basename(root), ...(await dig(root, project)) };
}

/** Date the findings of a project read from `root`. */
export async function dig(root, project) {
  const findings = findDead(project);
  const dates = await fileDates(root);
  const blames = new Map();
  const now = Date.now();
  const graves = [];
  for (const [i, finding] of findings.entries()) {
    const fileDate = dates.get(finding.path);
    let born = fileDate ? Date.parse(fileDate.born) : now;
    let author = fileDate?.bornBy ?? 'you';
    let touched = fileDate ? Date.parse(fileDate.touched) : now;
    // Exports and dependencies are dated by the line that declares them.
    if (finding.kind !== 'file' && i < MAX_BLAMED) {
      if (!blames.has(finding.path)) blames.set(finding.path, await blame(root, finding.path));
      const lines = blames.get(finding.path);
      const line = finding.kind === 'dependency' ? lineOfDependency(project.files.get('package.json'), finding.name) : finding.line;
      const who = lines.get(line);
      if (who?.time && who.author !== 'Not Committed Yet') {
        born = who.time;
        author = who.author;
        touched = who.time;
      }
      finding.line = line;
    }
    graves.push({ ...finding, born, author, touched });
  }
  graves.sort((a, b) => a.born - b.born);
  const oldest = graves[0];
  return {
    graves,
    stats: {
      graves: graves.length,
      files: graves.filter((g) => g.kind === 'file').length,
      exports: graves.filter((g) => g.kind === 'export').length,
      dependencies: graves.filter((g) => g.kind === 'dependency').length,
      deadLines: graves.filter((g) => g.kind === 'file').reduce((sum, g) => sum + g.size, 0),
      oldest: oldest ? oldest.born : null,
      scanned: [...project.files.keys()].length,
    },
  };
}

/** Line number of a dependency in package.json (1-based), or 0. */
function lineOfDependency(json = '', name) {
  const index = json.split('\n').findIndex((line) => line.includes(`"${name}"`));
  return index + 1;
}
