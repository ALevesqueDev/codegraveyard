/**
 * Find dead code in a JavaScript / TypeScript project:
 *   - files nothing imports,
 *   - exports nothing imports and their own file never uses,
 *   - dependencies in package.json nothing imports.
 *
 * Rule of thumb: better to miss a dead file than to bury a living one. Entry points, tests,
 * configs, framework routes and files referenced by name ('/sw.js') are never reported.
 */
import { posix } from 'node:path';

export const CODE = /\.(m?[jt]sx?|cjs|cts)$/i;
const EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'];

/** Replace comments with spaces, keeping every character position (and so every line number). */
export function blankComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])(\/\/.*)$/gm, (m, before, comment) => before + ' '.repeat(comment.length));
}

const lineAt = (code, index) => code.slice(0, index).split('\n').length;

/** Lines of a file; the newline that ends the last line does not start another one. */
export const countLines = (text) => (text ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0);

/** "a, b as c, type D" → the names before "as": the names taken from the other module. */
const sourceNames = (list) => list.split(',').map((part) => part.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]).filter(Boolean);
/** "a, b as c" → the names after "as": the names this module exposes. */
const exposedNames = (list) => list.split(',').map((part) => part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop()).filter(Boolean);

/**
 * What a module imports and exports.
 * @returns {{ imports: { spec: string, names: string[] | '*' }[], exports: { name: string, line: number, kind: string }[], commonjs: boolean }}
 */
export function parseModule(content) {
  const code = blankComments(content);
  const imports = [];
  for (const [, clause, spec] of code.matchAll(/\bimport\s+(?:type\s+)?([\w*{}\s,$]+?)\s*from\s*['"]([^'"]+)['"]/g)) {
    if (/\*\s*as\s/.test(clause)) {
      imports.push({ spec, names: '*' });
      continue;
    }
    const names = [];
    const [, defaultName] = clause.match(/^\s*([\w$]+)\s*(,|$)/) ?? [];
    if (defaultName) names.push('default');
    const braces = clause.match(/\{([^}]*)\}/);
    if (braces) names.push(...sourceNames(braces[1]));
    imports.push({ spec, names });
  }
  for (const [, spec] of code.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)) imports.push({ spec, names: [] }); // side effect only
  for (const [, what, spec] of code.matchAll(/\bexport\s+(?:type\s+)?(\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s*from\s*['"]([^'"]+)['"]/g)) {
    imports.push({ spec, names: what.startsWith('*') ? '*' : sourceNames(what.slice(1, -1)) });
  }
  for (const [, spec] of code.matchAll(/\b(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) imports.push({ spec, names: '*' });

  const exports = [];
  for (const match of code.matchAll(/^[ \t]*export\s+(default\s+)?(?:declare\s+)?(?:async\s+)?(function\*?|class|const|let|var|enum|interface|type|abstract\s+class)\s+([A-Za-z_$][\w$]*)/gm)) {
    const [, isDefault, keyword, name] = match;
    exports.push({ name: isDefault ? 'default' : name, local: name, line: lineAt(code, match.index), kind: /interface|type/.test(keyword) ? 'type' : keyword.includes('class') ? 'class' : keyword.includes('function') ? 'function' : 'value' });
  }
  for (const match of code.matchAll(/^[ \t]*export\s+default\s+(?!(?:async\s+)?function|class|abstract)/gm)) {
    exports.push({ name: 'default', local: null, line: lineAt(code, match.index), kind: 'value' });
  }
  for (const match of code.matchAll(/^[ \t]*export\s+(?:type\s+)?\{([^}]*)\}(?!\s*from)/gm)) {
    const locals = sourceNames(match[1]);
    exposedNames(match[1]).forEach((name, i) => exports.push({ name, local: locals[i], line: lineAt(code, match.index), kind: 'value', listed: true }));
  }
  const commonjs = /\bmodule\.exports\b|\bexports\.[\w$]+\s*=/.test(code);
  return { imports, exports, commonjs };
}

/** Resolve an import to a file of the project, or null for a package. */
export function resolveImport(spec, from, files) {
  let base;
  if (spec.startsWith('.')) base = posix.join(posix.dirname(from), spec);
  else if (/^[@~]\//.test(spec)) return tryFile(`src/${spec.slice(2)}`, files) ?? tryFile(spec.slice(2), files);
  else if (spec.startsWith('/')) base = spec.slice(1);
  else return null;
  return tryFile(base, files);
}

function tryFile(base, files) {
  const clean = posix.normalize(base);
  if (files.has(clean)) return clean;
  const stem = clean.replace(/\.(m?[jt]sx?|cjs|cts)$/, '');
  for (const ext of EXTENSIONS) if (files.has(stem + ext)) return stem + ext;
  for (const ext of EXTENSIONS) if (files.has(`${clean}/index${ext}`)) return `${clean}/index${ext}`;
  return null;
}

/** "lodash/merge" → "lodash", "@scope/pkg/x" → "@scope/pkg". */
export const packageOf = (spec) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);

/** Files that tools or frameworks load by convention, not through imports. */
export function isConventional(path) {
  return [
    /(^|\/)(__tests__|__mocks__|tests?|spec|e2e|cypress|playwright|fixtures?)\//, // tests
    /\.(test|spec|stories|story|bench|e2e)\.[^/]+$/,
    /(^|\/)[^/]*\.config\.[^/]+$/, // vite.config.ts, jest.config.js...
    /(^|\/)\.[^/]*rc\.[cm]?[jt]s$/, // .eslintrc.js
    /(^|\/)(setupTests|jest\.setup|vitest\.setup|global-setup)\.[^/]+$/,
    /(^|\/)(pages|app|routes)\//, // file-based routing (Next, Remix, SvelteKit, Nuxt)
    /(^|\/)(middleware|instrumentation)\.[^/]+$/,
    /(^|\/)(bin|scripts?|migrations?|seeds?|public|static)\//, // run or served directly
    /^(src\/)?(index|main|app|server|cli|worker)\.[^/]+$/, // usual entry points
    /(^|\/)(sw|service-worker)\.[^/]+$/,
  ].some((pattern) => pattern.test(path));
}

/** Entry points declared in package.json: main, module, bin, exports, and files run by scripts. */
export function entryPoints(pkg) {
  const entries = new Set();
  const add = (value) => {
    if (typeof value === 'string') entries.add(posix.normalize(value.replace(/^\.\//, '')));
    else if (value && typeof value === 'object') Object.values(value).forEach(add);
  };
  if (!pkg) return entries;
  add(pkg.main);
  add(pkg.module);
  add(pkg.browser);
  add(pkg.bin);
  add(pkg.exports);
  for (const script of Object.values(pkg.scripts ?? {})) {
    for (const [file] of String(script).matchAll(/[\w./@-]+\.(?:m?[jt]sx?|cjs|cts)\b/g)) add(file);
  }
  return entries;
}

/**
 * Packages a framework needs without any file importing them (Next.js renders with react-dom itself).
 * Used when there is no package-lock.json to read the real peer dependencies from.
 */
const FRAMEWORK_PEERS = {
  next: ['react', 'react-dom'],
  gatsby: ['react', 'react-dom'],
  '@remix-run/react': ['react', 'react-dom'],
  'react-native': ['react'],
  expo: ['react', 'react-native'],
};

/**
 * The peer dependencies of each installed package: the packages it expects the project to provide.
 * Read from package-lock.json (v2 and v3 list every package with its peerDependencies).
 * @returns {Map<string, string[]>} package name → names of its peers
 */
export function peersOf(lockText) {
  const peers = new Map(Object.entries(FRAMEWORK_PEERS));
  let lock;
  try {
    lock = JSON.parse(lockText ?? '');
  } catch {
    return peers; // no lockfile, or a broken one: the built-in table only
  }
  for (const [path, info] of Object.entries(lock.packages ?? {})) {
    if (!path.startsWith('node_modules/') || !info.peerDependencies) continue;
    const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    peers.set(name, [...new Set([...(peers.get(name) ?? []), ...Object.keys(info.peerDependencies)])]);
  }
  return peers;
}

/**
 * @param {{ files: Map<string, string>, pkg?: object }} project - every text file read (path → content)
 * @returns {{ kind: 'file'|'export'|'dependency', path: string, name: string, line: number, size: number }[]}
 */
export function findDead({ files, pkg = null }) {
  const code = [...files.keys()].filter((p) => CODE.test(p) && !p.endsWith('.d.ts'));
  const codeSet = new Set(code);
  const modules = new Map(code.map((p) => [p, parseModule(files.get(p))]));
  const usage = new Map(code.map((p) => [p, { used: false, all: false, names: new Set() }]));
  const packagesOf = new Map(code.map((p) => [p, new Set()])); // file → packages it imports

  for (const [path, module] of modules) {
    for (const { spec, names } of module.imports) {
      const target = resolveImport(spec, path, codeSet);
      if (!target) {
        if (!spec.startsWith('.') && !spec.startsWith('node:')) packagesOf.get(path).add(packageOf(spec));
        continue;
      }
      if (target === path) continue;
      const use = usage.get(target);
      use.used = true;
      if (names === '*') use.all = true;
      else names.forEach((name) => use.names.add(name));
    }
  }

  // A file mentioned by name in a string elsewhere ('/sw.js', <script src="app.js">) is loaded somehow.
  const allText = [...files].map(([path, content]) => ({ path, content }));
  const referencedByName = (path) => {
    const name = posix.basename(path).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`['"\`/=]${name}(['"\`?#\\s>]|$)`, 'm');
    return allText.some((f) => f.path !== path && pattern.test(f.content));
  };

  const entries = entryPoints(pkg);
  const findings = [];
  for (const path of code) {
    const use = usage.get(path);
    const protectedFile = entries.has(path) || isConventional(path);
    if (!use.used && !protectedFile && !referencedByName(path)) {
      findings.push({ kind: 'file', path, name: posix.basename(path), line: 1, size: countLines(files.get(path)) });
      continue;
    }
    // Exports of an entry point are its public API; CommonJS and "import *" users hide which names are used.
    const module = modules.get(path);
    if (protectedFile || module.commonjs || use.all || !use.used) continue;
    const stripped = blankComments(files.get(path));
    for (const exp of module.exports) {
      if (use.names.has(exp.name)) continue;
      if (exp.name === 'default' && !exp.local) continue; // an anonymous default export: nothing to look up
      // Used inside its own file: the export keyword is unneeded, but the code is alive.
      const local = exp.local ?? exp.name;
      const mentions = stripped.match(new RegExp(`(?<![\\w$.])${local.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'))?.length ?? 0;
      if (mentions > (exp.listed ? 2 : 1)) continue;
      findings.push({ kind: 'export', path, name: exp.name === 'default' ? `default (${exp.local})` : exp.name, line: exp.line, size: 1, type: exp.kind });
    }
  }

  // Dependencies nothing imports, and no script or config file mentions. A package imported only by
  // dead files is dead too: it is buried with them.
  const deadFiles = new Set(findings.filter((f) => f.kind === 'file').map((f) => f.path));
  const packages = new Set(code.filter((p) => !deadFiles.has(p)).flatMap((p) => [...packagesOf.get(p)]));
  const scripts = Object.values(pkg?.scripts ?? {}).join('\n');
  const otherText = allText.filter((f) => !f.path.endsWith('package.json') && !f.path.endsWith('-lock.json') && !CODE.test(f.path)).map((f) => f.content).join('\n');
  const mentioned = (name) => {
    const quoted = new RegExp(`(^|[\\s'"\`(])${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}([\\s'"\`/)@]|$)`, 'm');
    return quoted.test(scripts) || quoted.test(otherText);
  };
  // A dependency another living package needs as a peer is alive, even if no file imports it.
  // devDependencies are never reported, so they always count as living.
  const peers = peersOf(files.get('package-lock.json'));
  const dependencies = Object.keys(pkg?.dependencies ?? {});
  const living = [...Object.keys(pkg?.devDependencies ?? {}), ...dependencies.filter((name) => packages.has(name) || mentioned(name))];
  const neededAsPeer = new Set(living.flatMap((name) => peers.get(name) ?? []));
  for (const name of dependencies) {
    if (name.startsWith('@types/') || packages.has(name) || neededAsPeer.has(name)) continue;
    if (mentioned(name)) continue;
    const buriedWith = code.filter((p) => deadFiles.has(p) && packagesOf.get(p).has(name));
    findings.push({ kind: 'dependency', path: 'package.json', name, line: 0, size: 0, ...(buriedWith.length && { buriedWith }) });
  }
  return findings;
}
