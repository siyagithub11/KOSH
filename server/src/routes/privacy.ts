import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { audit } from '../lib/audit.js';
import { clearSessionCookie, requireUser, verifyPassword } from '../lib/auth.js';
import { forbidden } from '../lib/errors.js';

export const RETENTION = { telemetryDays: 90, usageMonths: 13 };

export const privacyRoutes: FastifyPluginAsync = async (app) => {
  const { db, config } = app.deps;

  /** Public facts the privacy notice shows before anyone signs in. */
  app.get('/meta', async () => ({
    dataRegion: config.DATA_REGION,
    retention: RETENTION,
    grievanceOfficer: config.GRIEVANCE_OFFICER_NAME && config.GRIEVANCE_OFFICER_EMAIL
      ? { name: config.GRIEVANCE_OFFICER_NAME, email: config.GRIEVANCE_OFFICER_EMAIL }
      : null,
  }));

  app.get<{ Querystring: { limit?: string; before?: string } }>('/privacy/access-log', async (req) => {
    const s = requireUser(req);
    const limit = z.coerce.number().int().min(1).max(200).default(50).parse(req.query.limit);
    const before = z.coerce.number().int().positive().optional().parse(req.query.before);
    const { rows } = await db.query(
      `SELECT l.id, l.actor_type, l.action, l.target_type, l.target_id, d.name AS target_name,
              host(l.ip) AS ip, l.user_agent, l.created_at
         FROM audit_log l LEFT JOIN devices d ON l.target_type = 'device' AND d.id = l.target_id
        WHERE l.owner_id = $1 AND ($2::bigint IS NULL OR l.id < $2)
        ORDER BY l.id DESC LIMIT $3`, [s.userId, before ?? null, limit]);
    return {
      entries: rows.map((r) => ({
        id: Number(r.id), actorType: r.actor_type, action: r.action, targetType: r.target_type,
        targetId: r.target_id, targetName: r.target_name, ip: r.ip, userAgent: r.user_agent, at: r.created_at,
      })),
      nextBefore: rows.length === limit ? Number(rows[rows.length - 1].id) : null,
    };
  });

  app.get('/privacy/summary', async (req) => {
    const s = requireUser(req);
    const { rows } = await db.query(
      `SELECT d.id, d.name, d.platform, c.category, c.enabled, c.updated_at
         FROM devices d JOIN device_consents c ON c.device_id = d.id
        WHERE d.user_id = $1 ORDER BY d.created_at, c.category`, [s.userId]);
    const devices = new Map<string, { id: string; name: string; platform: string; consents: Record<string, { enabled: boolean; updatedAt: string }> }>();
    for (const r of rows) {
      const d = devices.get(r.id) ?? { id: r.id, name: r.name, platform: r.platform, consents: {} as Record<string, { enabled: boolean; updatedAt: string }> };
      d.consents[r.category] = { enabled: r.enabled, updatedAt: r.updated_at };
      devices.set(r.id, d);
    }
    return {
      devices: [...devices.values()],
      retention: RETENTION,
      storageRegion: config.DATA_REGION,
      viewers: [],
      neverCollected: ['messages', 'notification contents', 'screen contents', 'keystrokes', 'calls', 'browsing history', 'contacts', 'photos', 'files', 'precise location'],
    };
  });

  /** Everything we hold about the user, as one JSON file (DPDP right of access). */
  app.get('/privacy/export', async (req, reply) => {
    const s = requireUser(req);
    const q = async (sql: string) => (await db.query(sql, [s.userId])).rows;
    const data = {
      exportedAt: new Date().toISOString(),
      account: (await q('SELECT id, email, display_name, mfa_enabled, created_at FROM users WHERE id = $1'))[0],
      devices: await q('SELECT id, name, platform, manufacturer, model, os_version, os_build, agent_version, status, created_at, last_seen_at FROM devices WHERE user_id = $1'),
      consents: await q('SELECT c.* FROM device_consents c JOIN devices d ON d.id = c.device_id WHERE d.user_id = $1'),
      consentHistory: await q('SELECT device_id, category, enabled, source, created_at FROM consent_events WHERE user_id = $1 ORDER BY id'),
      telemetry: await q('SELECT t.device_id, t.collected_at, t.health, t.security FROM telemetry_snapshots t JOIN devices d ON d.id = t.device_id WHERE d.user_id = $1 ORDER BY t.collected_at'),
      installedApps: await q('SELECT a.* FROM installed_apps a JOIN devices d ON d.id = a.device_id WHERE d.user_id = $1'),
      appUsage: await q('SELECT u.* FROM app_usage_daily u JOIN devices d ON d.id = u.device_id WHERE d.user_id = $1'),
      alerts: await q('SELECT id, device_id, kind, severity, title, body, created_at, resolved_at FROM alerts WHERE user_id = $1'),
      integrations: await q('SELECT id, provider, external_account_id, username, account_type, scopes, created_at FROM integrations WHERE user_id = $1'),
      accessLog: await q('SELECT actor_type, actor_id, action, target_type, target_id, host(ip) AS ip, user_agent, created_at FROM audit_log WHERE owner_id = $1 ORDER BY id'),
    };
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'privacy.exported' }, req);
    const date = new Date().toISOString().slice(0, 10);
    reply.header('Content-Type', 'application/json; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="kosh-export-${date}.json"`);
    return JSON.stringify(data, null, 2);
  });

  /** Deletes the account and all data at once (DPDP right to erasure). Backups age out within 30 days. */
  app.delete('/account', async (req, reply) => {
    const s = requireUser(req);
    const body = z.object({ password: z.string().min(1), confirm: z.literal('DELETE') }).parse(req.body);
    const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1', [s.userId]);
    if (!(await verifyPassword(rows[0].password_hash, body.password))) {
      throw forbidden('wrong_password', 'Your password is incorrect.');
    }
    await db.query('DELETE FROM users WHERE id = $1', [s.userId]);
    clearSessionCookie(reply);
    req.log.info({ event: 'account.deleted' }, 'account deleted');
    return { ok: true };
  });
};
