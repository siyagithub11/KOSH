import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import path from 'node:path';
import { existsSync } from 'node:fs';
import type { Config } from './config.js';
import type { Db } from './lib/db.js';
import { Encryptor } from './lib/crypto.js';
import { HttpError } from './lib/errors.js';
import { SESSION_COOKIE, loadDevice, loadSession } from './lib/auth.js';
import { authRoutes } from './routes/auth.js';
import { deviceRoutes } from './routes/devices.js';
import { agentRoutes } from './routes/agent.js';
import { alertRoutes } from './routes/alerts.js';
import { privacyRoutes } from './routes/privacy.js';
import { integrationRoutes } from './routes/integrations.js';
import { InstagramClient, type FetchLike } from './lib/instagram.js';
import { serveDashboard } from './lib/staticSite.js';

export interface AppDeps {
  config: Config;
  db: Db;
  fetch?: FetchLike;
  logger?: boolean;
}

declare module 'fastify' {
  interface FastifyInstance {
    deps: { config: Config; db: Db; enc: Encryptor; instagram: InstagramClient };
  }
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function buildApp({ config, db, fetch: fetchImpl, logger }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: logger ?? config.NODE_ENV !== 'test',
    trustProxy: config.NODE_ENV === 'production',
    bodyLimit: 5 * 1024 * 1024,
  });

  app.decorate('deps', {
    config, db, enc: new Encryptor(config.APP_ENCRYPTION_KEY),
    instagram: new InstagramClient(config, fetchImpl ?? globalThis.fetch),
  });

  await app.register(cookie);
  await app.register(rateLimit, { global: false });

  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('X-Frame-Options', 'DENY');
    if (!req.url.startsWith('/api/')) return;
    reply.header('Cache-Control', 'no-store');

    if (req.url.startsWith('/api/v1/agent/')) {
      req.device = await loadDevice(db, req.headers.authorization);
      return;
    }
    // Cookie-authenticated API: block cross-site state changes (CSRF) by checking Origin.
    if (UNSAFE.has(req.method)) {
      const origin = req.headers.origin;
      const allowed = new URL(config.APP_ORIGIN).origin;
      if (origin && origin !== allowed) {
        return reply.code(403).send({ error: { code: 'bad_origin', message: 'Request blocked: unexpected origin.' } });
      }
      if (!origin && req.headers['sec-fetch-site'] === 'cross-site') {
        return reply.code(403).send({ error: { code: 'bad_origin', message: 'Request blocked: cross-site request.' } });
      }
    }
    req.session = await loadSession(db, req.cookies[SESSION_COOKIE]);
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.status).send({ error: { code: err.code, message: err.message } });
    }
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: {
          code: 'validation_failed',
          message: 'Some fields are invalid.',
          fields: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status === 429) {
      return reply.code(429).send({ error: { code: 'rate_limited', message: 'Too many attempts. Wait a few minutes and try again.' } });
    }
    if (status && status < 500) {
      return reply.code(status).send({ error: { code: 'request_error', message: (err as Error).message } });
    }
    req.log.error(err);
    return reply.code(500).send({ error: { code: 'internal', message: 'Something went wrong on our side. Try again.' } });
  });

  app.get('/api/v1/healthz', async () => {
    await db.query('SELECT 1');
    return { ok: true };
  });

  await app.register(authRoutes, { prefix: '/api/v1' });
  await app.register(deviceRoutes, { prefix: '/api/v1' });
  await app.register(agentRoutes, { prefix: '/api/v1' });
  await app.register(alertRoutes, { prefix: '/api/v1' });
  await app.register(privacyRoutes, { prefix: '/api/v1' });
  await app.register(integrationRoutes, { prefix: '/api/v1' });

  // In production the API also serves the built web dashboard.
  const dist = config.WEB_DIST_DIR ? path.resolve(config.WEB_DIST_DIR) : undefined;
  if (dist && existsSync(dist)) serveDashboard(app, dist);

  return app;
}
