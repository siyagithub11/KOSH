import { afterAll, beforeAll, expect, it } from 'vitest';
import { Browser, makeApp, resetDatabase, type TestCtx } from './helpers.js';

let ctx: TestCtx;
beforeAll(async () => { await resetDatabase(); ctx = await makeApp({ AUTH_RATE_LIMIT_MAX: '3' }); });
afterAll(async () => { await ctx.app.close(); await ctx.db.end(); });

it('slows down password guessing', async () => {
  const b = new Browser(ctx.app);
  const codes: number[] = [];
  for (let i = 0; i < 5; i++) {
    codes.push((await b.post('/api/v1/auth/login', { email: 'x@example.com', password: 'guess guess guess' })).statusCode);
  }
  expect(codes).toEqual([401, 401, 401, 429, 429]);
  const last = await b.post('/api/v1/auth/login', { email: 'x@example.com', password: 'guess' });
  expect(last.json().error.code).toBe('rate_limited');
});
