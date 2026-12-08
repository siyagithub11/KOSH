import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

/** Resolves a URL path to a file inside `root`, or null if it would escape `root`. */
export function safeResolve(root: string, urlPath: string): string | null {
  let decoded: string;
  try { decoded = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const full = path.resolve(root, '.' + path.posix.normalize('/' + decoded));
  return full === root || full.startsWith(root + path.sep) ? full : null;
}

/**
 * Serves the built dashboard: real files under `dist`, and index.html for every other non-API GET
 * so client-side routes work on reload. Hashed files under /assets are cached for a year.
 */
export function serveDashboard(app: FastifyInstance, distDir: string) {
  const root = path.resolve(distDir);
  app.setNotFoundHandler(async (req, reply) => {
    if (req.url.startsWith('/api/') || (req.method !== 'GET' && req.method !== 'HEAD')) {
      return reply.code(404).send({ error: { code: 'not_found', message: 'Not found.' } });
    }
    const file = safeResolve(root, req.url);
    if (!file) return reply.code(400).send('Bad path');
    let target = path.join(root, 'index.html');
    const s = await stat(file).catch(() => null);
    if (s?.isFile()) target = file;
    const isIndex = target.endsWith(`${path.sep}index.html`);
    reply.header('Content-Type', TYPES[path.extname(target)] ?? 'application/octet-stream');
    reply.header('Cache-Control', isIndex ? 'no-cache' : target.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
    return reply.send(await readFile(target));
  });
}
