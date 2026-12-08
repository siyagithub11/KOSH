import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { makeApp, resetDatabase, signUp, type TestCtx } from './helpers.js';
import type { FetchLike } from '../src/lib/instagram.js';

const IG = {
  INSTAGRAM_APP_ID: '990602627938098',
  INSTAGRAM_APP_SECRET: 'test-secret',
  INSTAGRAM_REDIRECT_URI: 'http://localhost:5173/api/v1/integrations/instagram/callback',
};

/** Fake Meta endpoints that record calls. */
function fakeMeta(accountType = 'BUSINESS') {
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const url = new URL(input);
    calls.push(`${init?.method ?? 'GET'} ${url.origin}${url.pathname}`);
    const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (url.href.startsWith('https://api.instagram.com/oauth/access_token')) {
      const form = new URLSearchParams(String(init?.body));
      if (form.get('code') !== 'good-code') return json({ error_message: 'Invalid code' }, 400);
      return json({ data: [{ access_token: 'short-token', user_id: '17841400000000000', permissions: 'instagram_business_basic' }] });
    }
    if (url.pathname === '/access_token') return json({ access_token: 'long-lived-token', token_type: 'bearer', expires_in: 5184000 });
    if (url.pathname === '/me') return json({ user_id: '17841400000000000', username: 'asha.studio', account_type: accountType, media_count: 2 });
    if (url.pathname === '/me/media') {
      expect(url.searchParams.get('access_token')).toBe('long-lived-token');
      return json({ data: [{ id: 'm1', caption: 'Launch day', media_type: 'IMAGE', permalink: 'https://instagram.com/p/x', timestamp: '2026-11-01T10:00:00+0000', like_count: 41, comments_count: 3 }] });
    }
    return json({ error: { message: 'unexpected' } }, 404);
  };
  return { fetchImpl, calls };
}

describe('Instagram, not configured', () => {
  let ctx: TestCtx;
  beforeAll(async () => { await resetDatabase(); ctx = await makeApp(); });
  afterAll(async () => { await ctx.app.close(); await ctx.db.end(); });
  it('reports that the server is not set up instead of pretending', async () => {
    const b = await signUp(ctx.app, 'asha@example.com');
    expect((await b.get('/api/v1/integrations')).json().available.instagram).toBe(false);
    const start = await b.post('/api/v1/integrations/instagram/start');
    expect(start.statusCode).toBe(503);
    expect(start.json().error.code).toBe('integration_not_configured');
  });
});

describe('Instagram, configured', () => {
  let ctx: TestCtx;
  let meta: ReturnType<typeof fakeMeta>;
  beforeAll(async () => { await resetDatabase(); });
  beforeEach(async () => {
    await ctx?.app.close(); await ctx?.db.end();
    meta = fakeMeta();
    ctx = await makeApp(IG, meta.fetchImpl);
    await ctx.db.query('TRUNCATE users RESTART IDENTITY CASCADE');
  });
  afterAll(async () => { await ctx.app.close(); await ctx.db.end(); });

  async function startAndCallback(code = 'good-code') {
    const b = await signUp(ctx.app, 'asha@example.com');
    const { url } = (await b.post('/api/v1/integrations/instagram/start')).json();
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe('https://www.instagram.com/oauth/authorize');
    expect(u.searchParams.get('scope')).toBe('instagram_business_basic');
    expect(u.searchParams.get('redirect_uri')).toBe(IG.INSTAGRAM_REDIRECT_URI);
    const state = u.searchParams.get('state')!;
    const cb = await b.get(`/api/v1/integrations/instagram/callback?code=${code}&state=${state}`);
    return { b, cb, state };
  }

  it('connects a professional account and stores the token encrypted', async () => {
    const { b, cb } = await startAndCallback();
    expect(cb.statusCode).toBe(302);
    expect(cb.headers.location).toBe('http://localhost:5173/accounts?instagram=connected');
    expect(meta.calls).toEqual([
      'POST https://api.instagram.com/oauth/access_token',
      'GET https://graph.instagram.com/access_token',
      'GET https://graph.instagram.com/me',
    ]);
    const list = (await b.get('/api/v1/integrations')).json().integrations;
    expect(list[0]).toMatchObject({ provider: 'instagram', username: 'asha.studio', accountType: 'BUSINESS', scopes: ['instagram_business_basic'] });
    const { rows } = await ctx.db.query('SELECT access_token_enc FROM integrations');
    expect(rows[0].access_token_enc).not.toContain('long-lived-token');

    const media = (await b.get(`/api/v1/integrations/${list[0].id}/instagram/media`)).json().media;
    expect(media[0]).toMatchObject({ id: 'm1', caption: 'Launch day', likeCount: 41, commentsCount: 3 });

    expect((await b.del(`/api/v1/integrations/${list[0].id}`)).statusCode).toBe(200);
    expect((await b.get('/api/v1/integrations')).json().integrations).toEqual([]);
  });

  it('refuses a reused or forged state', async () => {
    const { b, state } = await startAndCallback();
    const again = await b.get(`/api/v1/integrations/instagram/callback?code=good-code&state=${state}`);
    expect(again.headers.location).toMatch(/instagram=expired$/);
    const forged = await b.get('/api/v1/integrations/instagram/callback?code=good-code&state=forged-state-123');
    expect(forged.headers.location).toMatch(/instagram=expired$/);
  });

  it('handles a rejected code and a user who cancels', async () => {
    const { cb, b } = await startAndCallback('bad-code');
    expect(cb.headers.location).toMatch(/instagram=failed$/);
    const cancel = await b.get('/api/v1/integrations/instagram/callback?error=access_denied&state=x');
    expect(cancel.headers.location).toMatch(/instagram=cancelled$/);
  });

  it('rejects personal accounts, which have no API', async () => {
    await ctx.app.close(); await ctx.db.end();
    meta = fakeMeta('PERSONAL');
    ctx = await makeApp(IG, meta.fetchImpl);
    await ctx.db.query('TRUNCATE users RESTART IDENTITY CASCADE');
    const { cb } = await startAndCallback();
    expect(cb.headers.location).toMatch(/instagram=not_professional$/);
  });
});
