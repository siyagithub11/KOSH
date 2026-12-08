import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool } from '../src/lib/db.js';
import { TEST_DB, assertTestDatabase, makeApp, resetDatabase, type TestCtx } from './helpers.js';

describe('connection pool', () => {
  it('survives the server closing an idle connection, as Neon does when it scales to zero', async () => {
    const errors: string[] = [];
    const pool = createPool(TEST_DB, (e) => errors.push(e.message));
    const { rows } = await pool.query('SELECT pg_backend_pid() AS pid');
    const admin = new pg.Client({ connectionString: TEST_DB });
    await admin.connect();
    await admin.query('SELECT pg_terminate_backend($1)', [rows[0].pid]);
    await admin.end();
    await new Promise((r) => setTimeout(r, 200));
    expect(errors.length).toBeGreaterThan(0); // reported, not thrown
    expect((await pool.query('SELECT 1 AS ok')).rows[0].ok).toBe(1); // pool reconnects
    await pool.end();
  });
});

describe('test database guard', () => {
  it('refuses to wipe a database whose name does not end in _test', () => {
    expect(() => assertTestDatabase('postgres://u:p@ep-cool-1.ap-southeast-1.aws.neon.tech/kosh?sslmode=require')).toThrow(/Refusing/);
    expect(() => assertTestDatabase('postgres://u:p@localhost/neondb')).toThrow(/Refusing/);
    expect(() => assertTestDatabase('postgres://u:p@localhost/kosh_test')).not.toThrow();
  });
});

describe('data region', () => {
  let ctx: TestCtx;
  beforeAll(async () => { await resetDatabase(); ctx = await makeApp({ DATA_REGION: 'Singapore', GRIEVANCE_OFFICER_NAME: 'A Officer', GRIEVANCE_OFFICER_EMAIL: 'grievance@example.in' }); });
  afterAll(async () => { await ctx.app.close(); await ctx.db.end(); });
  it('reports the configured region publicly and in the privacy summary', async () => {
    expect((await ctx.app.inject({ url: '/api/v1/meta' })).json()).toMatchObject({ dataRegion: 'Singapore', retention: { telemetryDays: 90 }, grievanceOfficer: { name: 'A Officer', email: 'grievance@example.in' } });
  });
});
