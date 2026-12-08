import { hash, verify } from '@node-rs/argon2';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from './db.js';
import { newToken, sha256 } from './crypto.js';
import { unauthorized, forbidden } from './errors.js';

export const SESSION_COOKIE = 'kosh_session';

export interface SessionUser {
  sessionId: string;
  userId: string;
  email: string;
  displayName: string;
  mfaEnabled: boolean;
  mfaPassed: boolean;
}

export interface DeviceAuth {
  deviceId: string;
  userId: string;
  name: string;
  platform: 'android' | 'windows';
  status: 'active' | 'paused';
}

declare module 'fastify' {
  interface FastifyRequest {
    session?: SessionUser;
    device?: DeviceAuth;
  }
}

// OWASP-recommended argon2id parameters.
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
export const hashPassword = (pw: string) => hash(pw, ARGON);
export const verifyPassword = (stored: string, pw: string) => verify(stored, pw).catch(() => false);

// A fixed hash so login timing is similar whether or not the email exists.
let dummyHash: Promise<string> | undefined;
export const getDummyHash = () => (dummyHash ??= hashPassword('kosh-timing-equaliser'));

export async function createSession(
  db: Db, userId: string, mfaPassed: boolean, ttlHours: number, req: FastifyRequest,
): Promise<{ token: string; expiresAt: Date }> {
  const token = newToken();
  const expiresAt = new Date(Date.now() + ttlHours * 3_600_000);
  await db.query(
    `INSERT INTO sessions (user_id, token_hash, mfa_passed, ip, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, sha256(token), mfaPassed, req.ip, req.headers['user-agent'] ?? null, expiresAt],
  );
  return { token, expiresAt };
}

export async function loadSession(db: Db, token: string | undefined): Promise<SessionUser | undefined> {
  if (!token) return undefined;
  const { rows } = await db.query(
    `UPDATE sessions s SET last_seen_at = now()
       FROM users u
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.id = s.user_id
      RETURNING s.id, s.mfa_passed, u.id AS user_id, u.email, u.display_name, u.mfa_enabled`,
    [sha256(token)],
  );
  const r = rows[0];
  if (!r) return undefined;
  return {
    sessionId: r.id, userId: r.user_id, email: r.email, displayName: r.display_name,
    mfaEnabled: r.mfa_enabled, mfaPassed: r.mfa_passed,
  };
}

export async function loadDevice(db: Db, header: string | undefined): Promise<DeviceAuth | undefined> {
  const m = header?.match(/^Bearer (\S+)$/);
  if (!m) return undefined;
  const { rows } = await db.query(
    `UPDATE devices SET last_seen_at = now() WHERE token_hash = $1
     RETURNING id, user_id, name, platform, status`,
    [sha256(m[1])],
  );
  const r = rows[0];
  return r ? { deviceId: r.id, userId: r.user_id, name: r.name, platform: r.platform, status: r.status } : undefined;
}

/** Signed-in user with MFA completed (when enabled). */
export function requireUser(req: FastifyRequest): SessionUser {
  if (!req.session) throw unauthorized();
  if (!req.session.mfaPassed) throw forbidden('mfa_required', 'Enter your authentication code to continue.');
  return req.session;
}

export function requireDevice(req: FastifyRequest): DeviceAuth {
  if (!req.device) throw unauthorized('Device is not enrolled or its token was revoked.');
  return req.device;
}

export function setSessionCookie(reply: FastifyReply, token: string, expiresAt: Date, secure: boolean) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure, path: '/', expires: expiresAt,
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}
