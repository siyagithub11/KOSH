import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { audit } from '../lib/audit.js';
import { requireUser } from '../lib/auth.js';
import { newToken } from '../lib/crypto.js';
import { notFound, unauthorized } from '../lib/errors.js';

const STATE_TTL_MINUTES = 10;

export const integrationRoutes: FastifyPluginAsync = async (app) => {
  const { db, enc, instagram, config } = app.deps;

  app.get('/integrations', async (req) => {
    const s = requireUser(req);
    const { rows } = await db.query(
      `SELECT id, provider, username, account_type, scopes, token_expires_at, created_at
         FROM integrations WHERE user_id = $1 ORDER BY created_at`, [s.userId]);
    return {
      available: { instagram: instagram.configured },
      integrations: rows.map((r) => ({
        id: r.id, provider: r.provider, username: r.username, accountType: r.account_type, scopes: r.scopes,
        tokenExpiresAt: r.token_expires_at, connectedAt: r.created_at,
      })),
    };
  });

  app.post('/integrations/instagram/start', async (req) => {
    const s = requireUser(req);
    const state = newToken(24);
    const url = instagram.authorizeUrl(state); // throws 503 when not configured
    await db.query('DELETE FROM oauth_states WHERE created_at < now() - interval \'1 hour\'');
    await db.query('INSERT INTO oauth_states (state, user_id, provider) VALUES ($1, $2, $3)', [state, s.userId, 'instagram']);
    return { url };
  });

  /** OAuth redirect target. Finishes the connection, then sends the browser back to the dashboard. */
  app.get<{ Querystring: Record<string, string> }>('/integrations/instagram/callback', async (req, reply) => {
    const back = (status: string) => reply.redirect(`${config.APP_ORIGIN}/accounts?instagram=${status}`);
    const s = req.session;
    if (!s?.mfaPassed) throw unauthorized();
    const q = req.query;
    if (q.error) return back('cancelled');
    const state = z.string().min(10).parse(q.state);
    const code = z.string().min(1).parse(q.code);
    const { rows } = await db.query(
      `DELETE FROM oauth_states WHERE state = $1 AND user_id = $2 AND provider = 'instagram'
         AND created_at > now() - make_interval(mins => $3) RETURNING state`, [state, s.userId, STATE_TTL_MINUTES]);
    if (!rows[0]) return back('expired');

    try {
      const tok = await instagram.exchangeCode(code);
      const profile = await instagram.profile(tok.accessToken);
      if (profile.accountType && !['BUSINESS', 'MEDIA_CREATOR', 'CREATOR'].includes(profile.accountType.toUpperCase())) {
        return back('not_professional');
      }
      await db.query(
        `INSERT INTO integrations (user_id, provider, external_account_id, username, account_type, access_token_enc, token_expires_at, scopes)
         VALUES ($1, 'instagram', $2, $3, $4, $5, $6, $7)
         ON CONFLICT (user_id, provider, external_account_id) DO UPDATE SET
           username = EXCLUDED.username, account_type = EXCLUDED.account_type, access_token_enc = EXCLUDED.access_token_enc,
           token_expires_at = EXCLUDED.token_expires_at, scopes = EXCLUDED.scopes`,
        [s.userId, profile.userId, profile.username, profile.accountType, enc.encrypt(tok.accessToken), tok.expiresAt, tok.scopes]);
      await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'integration.instagram.connected' }, req);
      return back('connected');
    } catch (err) {
      req.log.warn({ err }, 'instagram connect failed');
      return back('failed');
    }
  });

  app.get<{ Params: { id: string } }>('/integrations/:id/instagram/media', async (req) => {
    const s = requireUser(req);
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw notFound('Account not found.');
    const { rows } = await db.query(
      `SELECT access_token_enc FROM integrations WHERE id = $1 AND user_id = $2 AND provider = 'instagram'`, [id.data, s.userId]);
    if (!rows[0]) throw notFound('Account not found.');
    const media = await instagram.recentMedia(enc.decrypt(rows[0].access_token_enc));
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'integration.instagram.media_viewed' }, req);
    return { media };
  });

  app.delete<{ Params: { id: string } }>('/integrations/:id', async (req) => {
    const s = requireUser(req);
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw notFound('Account not found.');
    const { rows } = await db.query('DELETE FROM integrations WHERE id = $1 AND user_id = $2 RETURNING provider', [id.data, s.userId]);
    if (!rows[0]) throw notFound('Account not found.');
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: `integration.${rows[0].provider}.disconnected` }, req);
    return { ok: true };
  });
};
