import pg from 'pg';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig, type Config } from '../src/config.js';
import { createPool, type Db } from '../src/lib/db.js';
import { migrate } from '../src/migrate.js';
import type { FetchLike } from '../src/lib/instagram.js';

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://kosh:kosh_dev@localhost:5432/kosh_test';
/** The tests wipe the whole database, so refuse any database not clearly meant for tests. */
export function assertTestDatabase(url: string) {
  const name = new URL(url).pathname.slice(1);
  if (!/_test$/.test(name)) {
    throw new Error(`Refusing to reset database "${name}": test database names must end in _test.`);
  }
}
export const ORIGIN = 'http://localhost:5173';

export async function resetDatabase() {
  assertTestDatabase(TEST_DB);
  const c = new pg.Client({ connectionString: TEST_DB });
  await c.connect();
  await c.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await c.end();
  await migrate(TEST_DB, () => {});
}

export interface TestCtx { app: FastifyInstance; db: Db; config: Config }

export async function makeApp(overrides: Partial<Record<string, string>> = {}, fetchImpl?: FetchLike): Promise<TestCtx> {
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: TEST_DB,
    APP_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    APP_ORIGIN: ORIGIN,
    AUTH_RATE_LIMIT_MAX: '1000',
    ...overrides,
  });
  const db = createPool(TEST_DB);
  const app = await buildApp({ config, db, fetch: fetchImpl, logger: false });
  return { app, db, config };
}

/** A browser-like client that keeps the session cookie and sends a same-origin Origin header. */
export class Browser {
  cookie = '';
  constructor(private app: FastifyInstance) {}
  async req(method: InjectOptions['method'], url: string, payload?: unknown, headers: Record<string, string> = {}) {
    const res = await this.app.inject({
      method, url, payload: payload as InjectOptions['payload'],
      headers: { origin: ORIGIN, ...(this.cookie ? { cookie: this.cookie } : {}), ...headers },
    });
    const set = res.headers['set-cookie'];
    for (const c of Array.isArray(set) ? set : set ? [set] : []) {
      const [pair] = c.split(';');
      if (pair.startsWith('kosh_session=')) this.cookie = pair.endsWith('=') ? '' : pair;
    }
    return res;
  }
  get = (url: string) => this.req('GET', url);
  post = (url: string, body?: unknown) => this.req('POST', url, body ?? {});
  put = (url: string, body?: unknown) => this.req('PUT', url, body ?? {});
  patch = (url: string, body?: unknown) => this.req('PATCH', url, body ?? {});
  del = (url: string, body?: unknown) => this.req('DELETE', url, body);
}

export async function signUp(app: FastifyInstance, email: string, password = 'correct horse battery') {
  const b = new Browser(app);
  const res = await b.post('/api/v1/auth/signup', { email, password, displayName: email.split('@')[0], acceptPrivacyNotice: true });
  if (res.statusCode !== 201) throw new Error(`signup failed: ${res.body}`);
  return b;
}

export async function enrollDevice(app: FastifyInstance, owner: Browser, platform: 'android' | 'windows',
  consents = { apps: true, usage: true, security: true }, name = platform === 'android' ? 'Personal phone' : 'Work laptop') {
  const codeRes = await owner.post('/api/v1/enrollments', { platform });
  const code = codeRes.json().code;
  const res = await app.inject({
    method: 'POST', url: '/api/v1/agent/enroll',
    payload: { code, platform, name, model: 'Test model', manufacturer: 'Test', osVersion: '1', agentVersion: '1.0.0', consents },
  });
  if (res.statusCode !== 201) throw new Error(`enroll failed: ${res.body}`);
  return res.json() as { deviceId: string; deviceToken: string; reportsTo: string };
}

export const GB = 1_000_000_000;
export function telemetry(over: Record<string, unknown> = {}, health: Record<string, unknown> = {}) {
  return {
    collectedAt: new Date().toISOString(),
    agentVersion: '1.0.0',
    health: {
      batteryPercent: 80, charging: false, batteryHealthPercent: 95,
      storage: [{ label: 'Disk C:', totalBytes: 500 * GB, usedBytes: 200 * GB }],
      memory: { totalBytes: 16 * GB, availableBytes: 8 * GB },
      uptimeSeconds: 3600,
      ...health,
    },
    ...over,
  };
}

export function agentPost(app: FastifyInstance, token: string, url: string, payload: unknown) {
  return app.inject({ method: 'POST', url, payload: payload as InjectOptions['payload'], headers: { authorization: `Bearer ${token}` } });
}
