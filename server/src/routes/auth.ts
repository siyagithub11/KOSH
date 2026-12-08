import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import {
  clearSessionCookie, createSession, getDummyHash, hashPassword, requireUser,
  setSessionCookie, verifyPassword,
} from '../lib/auth.js';
import { audit } from '../lib/audit.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../lib/errors.js';

authenticator.options = { window: 1 }; // accept the previous and next 30 s step for clock drift

const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);
const password = z.string().min(12, 'Use at least 12 characters').max(256);
const code = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code');


export const authRoutes: FastifyPluginAsync = async (app) => {
  const { db, config, enc } = app.deps;
  const secure = config.NODE_ENV === 'production';
  const LOGIN_LIMIT = { max: config.AUTH_RATE_LIMIT_MAX, timeWindow: '15 minutes' };

  app.post('/auth/signup', { config: { rateLimit: LOGIN_LIMIT } }, async (req, reply) => {
    const body = z.object({
      email, password, displayName: z.string().trim().min(1, 'Enter your name').max(80),
      acceptPrivacyNotice: z.literal(true, { error: 'Accept the privacy notice to continue' }),
    }).parse(req.body);
    const pwHash = await hashPassword(body.password);
    const { rows } = await db.query(
      `INSERT INTO users (email, password_hash, display_name) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING RETURNING id`,
      [body.email, pwHash, body.displayName],
    );
    if (!rows[0]) throw conflict('email_taken', 'An account with this email already exists. Sign in instead.');
    const userId = rows[0].id;
    await audit(db, { ownerId: userId, actorType: 'user', actorId: userId, action: 'account.created' }, req);
    const s = await createSession(db, userId, true, config.SESSION_TTL_HOURS, req);
    setSessionCookie(reply, s.token, s.expiresAt, secure);
    return reply.code(201).send({ user: { id: userId, email: body.email, displayName: body.displayName, mfaEnabled: false } });
  });

  app.post('/auth/login', { config: { rateLimit: LOGIN_LIMIT } }, async (req, reply) => {
    const body = z.object({ email, password: z.string().min(1).max(256) }).parse(req.body);
    const { rows } = await db.query('SELECT id, password_hash, mfa_enabled FROM users WHERE email = $1', [body.email]);
    const user = rows[0];
    const ok = await verifyPassword(user?.password_hash ?? (await getDummyHash()), body.password);
    if (!user || !ok) {
      if (user) await audit(db, { ownerId: user.id, actorType: 'system', action: 'auth.login_failed' }, req);
      throw unauthorized('Email or password is incorrect.');
    }
    const s = await createSession(db, user.id, !user.mfa_enabled, config.SESSION_TTL_HOURS, req);
    setSessionCookie(reply, s.token, s.expiresAt, secure);
    await audit(db, { ownerId: user.id, actorType: 'user', actorId: user.id, action: user.mfa_enabled ? 'auth.password_ok' : 'auth.login' }, req);
    return { mfaRequired: Boolean(user.mfa_enabled) };
  });

  app.post('/auth/mfa/verify', { config: { rateLimit: LOGIN_LIMIT } }, async (req) => {
    if (!req.session) throw unauthorized();
    const body = z.object({ code }).parse(req.body);
    const { rows } = await db.query('SELECT mfa_secret_enc FROM users WHERE id = $1 AND mfa_enabled', [req.session.userId]);
    if (!rows[0]) throw badRequest('mfa_not_enabled', 'Two-step verification is not turned on.');
    if (!authenticator.check(body.code, enc.decrypt(rows[0].mfa_secret_enc))) {
      await audit(db, { ownerId: req.session.userId, actorType: 'system', action: 'auth.mfa_failed' }, req);
      throw unauthorized('That code did not match. Check your authenticator app and try again.');
    }
    await db.query('UPDATE sessions SET mfa_passed = true WHERE id = $1', [req.session.sessionId]);
    await audit(db, { ownerId: req.session.userId, actorType: 'user', actorId: req.session.userId, action: 'auth.login' }, req);
    return { ok: true };
  });

  app.post('/auth/logout', async (req, reply) => {
    if (req.session) await db.query('DELETE FROM sessions WHERE id = $1', [req.session.sessionId]);
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.get('/auth/me', async (req) => {
    if (!req.session) throw unauthorized();
    const s = req.session;
    return {
      user: { id: s.userId, email: s.email, displayName: s.displayName, mfaEnabled: s.mfaEnabled },
      mfaPending: !s.mfaPassed,
    };
  });

  app.patch('/auth/me', async (req) => {
    const s = requireUser(req);
    const body = z.object({ displayName: z.string().trim().min(1).max(80) }).parse(req.body);
    await db.query('UPDATE users SET display_name = $1 WHERE id = $2', [body.displayName, s.userId]);
    return { ok: true };
  });

  app.post('/auth/password', { config: { rateLimit: LOGIN_LIMIT } }, async (req) => {
    const s = requireUser(req);
    const body = z.object({ currentPassword: z.string().min(1), newPassword: password }).parse(req.body);
    const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [s.userId]);
    if (!(await verifyPassword(rows[0].password_hash, body.currentPassword))) {
      throw forbidden('wrong_password', 'Your current password is incorrect.');
    }
    await db.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await hashPassword(body.newPassword), s.userId]);
    // Sign out every other session.
    await db.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [s.userId, s.sessionId]);
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'auth.password_changed' }, req);
    return { ok: true };
  });

  // Step 1 of enabling MFA: create a secret (stored encrypted, not active until confirmed).
  app.post('/auth/mfa/setup', async (req) => {
    const s = requireUser(req);
    if (s.mfaEnabled) throw conflict('mfa_already_enabled', 'Two-step verification is already on.');
    const secret = authenticator.generateSecret();
    await db.query('UPDATE users SET mfa_secret_enc = $1 WHERE id = $2', [enc.encrypt(secret), s.userId]);
    const otpauthUrl = authenticator.keyuri(s.email, 'Kosh', secret);
    return { secret, otpauthUrl, qrDataUrl: await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 220 }) };
  });

  app.post('/auth/mfa/enable', async (req) => {
    const s = requireUser(req);
    const body = z.object({ code }).parse(req.body);
    const { rows } = await db.query('SELECT mfa_secret_enc FROM users WHERE id = $1', [s.userId]);
    if (!rows[0]?.mfa_secret_enc) throw badRequest('mfa_not_set_up', 'Start setup first.');
    if (!authenticator.check(body.code, enc.decrypt(rows[0].mfa_secret_enc))) {
      throw badRequest('bad_code', 'That code did not match. Make sure your phone clock is correct.');
    }
    await db.query('UPDATE users SET mfa_enabled = true WHERE id = $1', [s.userId]);
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'auth.mfa_enabled' }, req);
    return { ok: true };
  });

  app.post('/auth/mfa/disable', async (req) => {
    const s = requireUser(req);
    const body = z.object({ code, password: z.string().min(1) }).parse(req.body);
    const { rows } = await db.query('SELECT password_hash, mfa_secret_enc, mfa_enabled FROM users WHERE id = $1', [s.userId]);
    const u = rows[0];
    if (!u.mfa_enabled) throw badRequest('mfa_not_enabled', 'Two-step verification is not turned on.');
    if (!(await verifyPassword(u.password_hash, body.password)) || !authenticator.check(body.code, enc.decrypt(u.mfa_secret_enc))) {
      throw forbidden('verification_failed', 'Password or code is incorrect.');
    }
    await db.query('UPDATE users SET mfa_enabled = false, mfa_secret_enc = NULL WHERE id = $1', [s.userId]);
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'auth.mfa_disabled' }, req);
    return { ok: true };
  });

  app.get('/auth/sessions', async (req) => {
    const s = requireUser(req);
    const { rows } = await db.query(
      `SELECT id, host(ip) AS ip, user_agent, created_at, last_seen_at FROM sessions
        WHERE user_id = $1 AND expires_at > now() ORDER BY last_seen_at DESC`, [s.userId]);
    return {
      sessions: rows.map((r) => ({
        id: r.id, ip: r.ip, userAgent: r.user_agent, createdAt: r.created_at, lastSeenAt: r.last_seen_at,
        current: r.id === s.sessionId,
      })),
    };
  });

  app.delete<{ Params: { id: string } }>('/auth/sessions/:id', async (req) => {
    const s = requireUser(req);
    const id = z.string().uuid().parse(req.params.id);
    const { rowCount } = await db.query('DELETE FROM sessions WHERE id = $1 AND user_id = $2', [id, s.userId]);
    if (!rowCount) throw notFound('Session not found.');
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'auth.session_revoked' }, req);
    return { ok: true };
  });
};
