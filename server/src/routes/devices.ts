import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../lib/auth.js';
import { audit } from '../lib/audit.js';
import { newEnrollmentCode, sha256 } from '../lib/crypto.js';
import { badRequest, notFound } from '../lib/errors.js';
import { consentsFor, listDevices } from '../lib/deviceView.js';
import { withTx } from '../lib/db.js';
import { CATEGORIES, OPTIONAL_CATEGORIES } from '../lib/schemas.js';

export const ENROLLMENT_TTL_MINUTES = 15;
const uuid = z.string().uuid();

export const deviceRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.deps;

  async function ownedDevice(userId: string, rawId: string) {
    const id = uuid.safeParse(rawId);
    if (!id.success) throw notFound('Device not found.');
    const devices = await listDevices(db, userId, id.data);
    if (!devices[0]) throw notFound('Device not found.');
    return devices[0];
  }

  app.post('/enrollments', async (req, reply) => {
    const s = requireUser(req);
    const body = z.object({ platform: z.enum(['android', 'windows']) }).parse(req.body);
    const code = newEnrollmentCode();
    const expiresAt = new Date(Date.now() + ENROLLMENT_TTL_MINUTES * 60_000);
    await db.query(
      'INSERT INTO enrollment_codes (user_id, code_hash, platform, expires_at) VALUES ($1, $2, $3, $4)',
      [s.userId, sha256(code), body.platform, expiresAt],
    );
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'enrollment.code_created' }, req);
    return reply.code(201).send({ code, platform: body.platform, expiresAt });
  });

  app.get('/overview', async (req) => {
    const s = requireUser(req);
    const devices = await listDevices(db, s.userId);
    const { rows: alerts } = await db.query(
      `SELECT a.id, a.device_id, a.kind, a.severity, a.title, a.body, a.created_at
         FROM alerts a WHERE a.user_id = $1 AND a.resolved_at IS NULL
        ORDER BY CASE a.severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, a.created_at DESC
        LIMIT 20`, [s.userId]);
    const { rows: integ } = await db.query(
      'SELECT id, provider, username, account_type, created_at FROM integrations WHERE user_id = $1', [s.userId]);
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'overview.viewed' }, req);
    return {
      devices,
      alerts: alerts.map((a) => ({ id: a.id, deviceId: a.device_id, kind: a.kind, severity: a.severity, title: a.title, body: a.body, createdAt: a.created_at })),
      integrations: integ.map((i) => ({ id: i.id, provider: i.provider, username: i.username, accountType: i.account_type, connectedAt: i.created_at })),
      sharing: { viewers: 0, note: 'Personal accounts never share device data with other people.' },
    };
  });

  app.get('/devices', async (req) => {
    const s = requireUser(req);
    const devices = await listDevices(db, s.userId);
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'devices.listed' }, req);
    return { devices };
  });

  app.get<{ Params: { id: string } }>('/devices/:id', async (req) => {
    const s = requireUser(req);
    const device = await ownedDevice(s.userId, req.params.id);
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'device.viewed', targetType: 'device', targetId: device.id }, req);
    return { device: { ...device, consents: await consentsFor(db, device.id) } };
  });

  app.patch<{ Params: { id: string } }>('/devices/:id', async (req) => {
    const s = requireUser(req);
    const device = await ownedDevice(s.userId, req.params.id);
    const body = z.object({ name: z.string().trim().min(1).max(80) }).parse(req.body);
    await db.query('UPDATE devices SET name = $1 WHERE id = $2', [body.name, device.id]);
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'device.renamed', targetType: 'device', targetId: device.id }, req);
    return { ok: true };
  });

  for (const action of ['pause', 'resume'] as const) {
    app.post<{ Params: { id: string } }>(`/devices/:id/${action}`, async (req) => {
      const s = requireUser(req);
      const device = await ownedDevice(s.userId, req.params.id);
      await db.query('UPDATE devices SET status = $1 WHERE id = $2', [action === 'pause' ? 'paused' : 'active', device.id]);
      await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: `device.${action}d`, targetType: 'device', targetId: device.id }, req);
      return { ok: true, status: action === 'pause' ? 'paused' : 'active' };
    });
  }

  /** Removes the device and every piece of data collected from it. The agent's token stops working at once. */
  app.delete<{ Params: { id: string } }>('/devices/:id', async (req) => {
    const s = requireUser(req);
    const device = await ownedDevice(s.userId, req.params.id);
    await db.query('DELETE FROM devices WHERE id = $1', [device.id]);
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'device.removed', targetType: 'device', targetId: device.id }, req);
    return { ok: true };
  });

  app.get<{ Params: { id: string } }>('/devices/:id/apps', async (req) => {
    const s = requireUser(req);
    const device = await ownedDevice(s.userId, req.params.id);
    const { rows } = await db.query(
      `SELECT a.app_key, a.name, a.publisher, a.version, a.installed_at, a.updated_at, a.size_bytes, a.is_system,
              a.starts_at_login, a.permissions,
              COALESCE(u.today_seconds, 0) AS today_seconds, COALESCE(u.week_seconds, 0) AS week_seconds, u.last_used_at
         FROM installed_apps a
         LEFT JOIN LATERAL (
           SELECT sum(foreground_seconds) FILTER (WHERE day = (SELECT max(day) FROM app_usage_daily WHERE device_id = a.device_id))::int AS today_seconds,
                  sum(foreground_seconds) FILTER (WHERE day > current_date - 7)::int AS week_seconds,
                  max(last_used_at) AS last_used_at
             FROM app_usage_daily WHERE device_id = a.device_id AND app_key = a.app_key) u ON true
        WHERE a.device_id = $1
        ORDER BY a.is_system, lower(a.name)`, [device.id]);
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'device.apps_viewed', targetType: 'device', targetId: device.id }, req);
    return {
      apps: rows.map((r) => ({
        key: r.app_key, name: r.name, publisher: r.publisher, version: r.version, installedAt: r.installed_at,
        updatedAt: r.updated_at, sizeBytes: r.size_bytes == null ? null : Number(r.size_bytes), isSystem: r.is_system,
        startsAtLogin: r.starts_at_login, permissions: r.permissions,
        usage: { latestDaySeconds: r.today_seconds, last7DaysSeconds: r.week_seconds, lastUsedAt: r.last_used_at },
      })),
    };
  });

  app.get<{ Params: { id: string }; Querystring: { days?: string } }>('/devices/:id/usage', async (req) => {
    const s = requireUser(req);
    const device = await ownedDevice(s.userId, req.params.id);
    const days = z.coerce.number().int().min(1).max(90).default(7).parse(req.query.days);
    const { rows } = await db.query(
      `SELECT day::text, sum(foreground_seconds)::int AS seconds
         FROM app_usage_daily WHERE device_id = $1 AND day > current_date - $2::int
        GROUP BY day ORDER BY day`, [device.id, days]);
    await audit(db, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: 'device.usage_viewed', targetType: 'device', targetId: device.id }, req);
    return { days: rows.map((r) => ({ day: r.day, seconds: r.seconds })) };
  });

  app.get<{ Params: { id: string } }>('/devices/:id/access-log', async (req) => {
    const s = requireUser(req);
    const device = await ownedDevice(s.userId, req.params.id);
    const { rows } = await db.query(
      `SELECT actor_type, action, host(ip) AS ip, user_agent, created_at FROM audit_log
        WHERE owner_id = $1 AND target_id = $2 ORDER BY created_at DESC LIMIT 20`, [s.userId, device.id]);
    return { entries: rows.map((r) => ({ actorType: r.actor_type, action: r.action, ip: r.ip, userAgent: r.user_agent, at: r.created_at })) };
  });

  app.put<{ Params: { id: string; category: string } }>('/devices/:id/consents/:category', async (req) => {
    const s = requireUser(req);
    const device = await ownedDevice(s.userId, req.params.id);
    const category = z.enum(CATEGORIES).parse(req.params.category);
    if (!OPTIONAL_CATEGORIES.includes(category)) {
      throw badRequest('consent_required', 'Device health is needed for the dashboard. Remove the device to stop all collection.');
    }
    const { enabled } = z.object({ enabled: z.boolean() }).parse(req.body);
    await withTx(db, async (tx) => {
      await tx.query(
        `INSERT INTO device_consents (device_id, category, enabled) VALUES ($1, $2, $3)
         ON CONFLICT (device_id, category) DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()`,
        [device.id, category, enabled]);
      await tx.query(
        'INSERT INTO consent_events (user_id, device_id, category, enabled, source) VALUES ($1, $2, $3, $4, $5)',
        [s.userId, device.id, category, enabled, 'dashboard']);
      // Withdrawing consent also deletes what was collected under it.
      if (!enabled && category === 'apps') await tx.query('DELETE FROM installed_apps WHERE device_id = $1', [device.id]);
      if (!enabled && category === 'usage') await tx.query('DELETE FROM app_usage_daily WHERE device_id = $1', [device.id]);
      if (!enabled && category === 'security') {
        await tx.query('UPDATE telemetry_snapshots SET security = NULL WHERE device_id = $1', [device.id]);
        await tx.query(`UPDATE alerts SET resolved_at = now() WHERE device_id = $1 AND resolved_at IS NULL
                          AND kind IN ('antivirus_off','firewall_off','bitlocker_off','updates_pending')`, [device.id]);
      }
      await audit(tx, { ownerId: s.userId, actorType: 'user', actorId: s.userId, action: `consent.${category}.${enabled ? 'granted' : 'withdrawn'}`, targetType: 'device', targetId: device.id }, req);
    });
    return { consents: await consentsFor(db, device.id) };
  });
};
