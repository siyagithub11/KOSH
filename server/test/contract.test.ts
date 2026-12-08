import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollSchema, telemetrySchema } from '../src/lib/schemas.js';
import { agentPost, makeApp, resetDatabase, signUp, type TestCtx } from './helpers.js';

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../agents/contract/${name}.json`, import.meta.url), 'utf8'));

describe('agent contract fixtures', () => {
  for (const platform of ['android', 'windows'] as const) {
    it(`${platform} enrollment payload matches the schema`, () => {
      const r = enrollSchema.safeParse(fixture(`${platform}-enroll`));
      expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
    });
    it(`${platform} telemetry payload matches the strict schema`, () => {
      const r = telemetrySchema.safeParse(fixture(`${platform}-telemetry`));
      expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
    });
  }
});

describe('agent contract through the API', () => {
  let ctx: TestCtx;
  beforeAll(async () => { await resetDatabase(); ctx = await makeApp(); });
  afterAll(async () => { await ctx.app.close(); await ctx.db.end(); });

  for (const platform of ['android', 'windows'] as const) {
    it(`${platform}: enroll and report exactly as the agent does`, async () => {
      const owner = await signUp(ctx.app, `${platform}@example.com`);
      const { code } = (await owner.post('/api/v1/enrollments', { platform })).json();
      const enroll = await ctx.app.inject({ method: 'POST', url: '/api/v1/agent/enroll', payload: { ...fixture(`${platform}-enroll`), code } });
      expect(enroll.statusCode).toBe(201);
      const { deviceToken } = enroll.json();
      const cfg = await ctx.app.inject({ method: 'GET', url: '/api/v1/agent/config', headers: { authorization: `Bearer ${deviceToken}` } });
      expect(Object.keys(cfg.json()).sort()).toEqual(['checkInMinutes', 'consents', 'deviceId', 'paused', 'reportsTo']);
      const res = await agentPost(ctx.app, deviceToken, '/api/v1/agent/telemetry', fixture(`${platform}-telemetry`));
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().accepted).toBe(true);
    });
  }
});
