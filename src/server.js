/**
 * Local web server for the graveyard. Listens on 127.0.0.1 only: your code never leaves the machine.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

/** @param {() => Promise<object>} load - digs the repository (called again on "dig again") */
export async function createApp(load) {
  let data = await load();
  let hosts = new Set();
  const send = (res, code, type, body) => res.writeHead(code, { ...HEADERS, 'Content-Type': type }).end(body);
  const json = (res, code, body) => send(res, code, 'application/json', JSON.stringify(body));

  const server = createServer(async (req, res) => {
    // Only answer requests addressed to this machine (DNS rebinding) and coming from this page (CSRF).
    if (!hosts.has(req.headers.host)) return json(res, 421, { error: 'Unexpected host' });
    if (req.method !== 'GET' && req.headers.origin && !hosts.has(req.headers.origin.replace(/^https?:\/\//, ''))) return json(res, 403, { error: 'Cross-site request refused' });
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/api/graves') return json(res, 200, data);
      if (url.pathname === '/api/dig' && req.method === 'POST') {
        data = await load();
        return json(res, 200, data);
      }
      if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
      const file = normalize(join(PUBLIC, url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname)));
      if (!file.startsWith(PUBLIC.replace(/[\\/]$/, '') + sep)) return json(res, 403, { error: 'Forbidden' });
      const body = await readFile(file).catch(() => null);
      if (!body) return json(res, 404, { error: 'Not found' });
      return send(res, 200, TYPES[extname(file)] ?? 'application/octet-stream', body);
    } catch (error) {
      return json(res, 500, { error: error.message });
    }
  });

  /** Listen on the first free port from `port` upwards; returns the port in use. */
  const listen = (port, attempts = 10) => new Promise((resolve, reject) => {
    server.once('error', (error) => {
      if (error.code === 'EADDRINUSE' && attempts > 1) resolve(listen(port + 1, attempts - 1));
      else reject(error);
    });
    server.listen(port, '127.0.0.1', () => {
      hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
      resolve(port);
    });
  });

  return { server, listen };
}
