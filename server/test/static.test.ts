import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { safeResolve } from '../src/lib/staticSite.js';
import { makeApp, resetDatabase, type TestCtx } from './helpers.js';

const dist = mkdtempSync(path.join(tmpdir(), 'kosh-dist-'));
mkdirSync(path.join(dist, 'assets'));
writeFileSync(path.join(dist, 'index.html'), '<!doctype html><title>Kosh</title>');
writeFileSync(path.join(dist, 'assets', 'app-abc.js'), 'console.log(1)');
writeFileSync(path.join(path.dirname(dist), 'secret.txt'), 'do not serve');

describe('safeResolve', () => {
  it('keeps every path inside the root', () => {
    expect(safeResolve(dist, '/assets/app-abc.js')).toBe(path.join(dist, 'assets', 'app-abc.js'));
    for (const bad of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/..%5csecret.txt', '/a%00b', '/%E0%A4%A']) {
      const r = safeResolve(dist, bad);
      expect(r === null || r.startsWith(dist + path.sep), bad).toBe(true);
    }
  });
});

describe('dashboard serving', () => {
  let ctx: TestCtx;
  beforeAll(async () => { await resetDatabase(); ctx = await makeApp({ WEB_DIST_DIR: dist }); });
  afterAll(async () => { await ctx.app.close(); await ctx.db.end(); });

  it('serves assets with long caching and routes the rest to index.html', async () => {
    const asset = await ctx.app.inject({ url: '/assets/app-abc.js' });
    expect(asset.headers['content-type']).toMatch(/javascript/);
    expect(asset.headers['cache-control']).toMatch(/immutable/);
    const route = await ctx.app.inject({ url: '/devices/123' });
    expect(route.body).toContain('<title>Kosh</title>');
    expect(route.headers['cache-control']).toBe('no-cache');
  });
  it('never serves files outside the build folder', async () => {
    for (const url of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt']) {
      const r = await ctx.app.inject({ url });
      expect(r.body, url).not.toContain('do not serve');
    }
  });
  it('keeps unknown API paths as JSON 404s', async () => {
    const r = await ctx.app.inject({ url: '/api/v1/nope' });
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('not_found');
  });
});
