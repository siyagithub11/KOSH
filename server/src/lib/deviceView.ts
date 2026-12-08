import type { Queryable } from './db.js';
import { ONLINE_WINDOW_MINUTES } from './alertRules.js';
import { CATEGORIES, type Category } from './schemas.js';

export type DeviceState = 'healthy' | 'needs_attention' | 'offline' | 'paused' | 'waiting';

export function deviceState(row: { status: string; last_seen_at: Date | null; open_alerts: number; has_telemetry: boolean }, now = new Date()): DeviceState {
  if (row.status === 'paused') return 'paused';
  if (!row.has_telemetry) return 'waiting';
  if (!row.last_seen_at || now.getTime() - row.last_seen_at.getTime() > ONLINE_WINDOW_MINUTES * 60_000) return 'offline';
  return row.open_alerts > 0 ? 'needs_attention' : 'healthy';
}

export async function consentsFor(db: Queryable, deviceId: string): Promise<Record<Category, boolean>> {
  const { rows } = await db.query('SELECT category, enabled FROM device_consents WHERE device_id = $1', [deviceId]);
  const out = Object.fromEntries(CATEGORIES.map((c) => [c, false])) as Record<Category, boolean>;
  for (const r of rows) out[r.category as Category] = r.enabled;
  return out;
}

/** Devices for a user with their latest snapshot and alert counts. */
export async function listDevices(db: Queryable, userId: string, deviceId?: string) {
  const { rows } = await db.query(
    `SELECT d.id, d.name, d.platform, d.manufacturer, d.model, d.os_version, d.os_build, d.agent_version,
            d.status, d.created_at, d.last_seen_at,
            t.collected_at, t.health, t.security,
            (t.id IS NOT NULL) AS has_telemetry,
            (SELECT count(*)::int FROM alerts a WHERE a.device_id = d.id AND a.resolved_at IS NULL
               AND a.severity IN ('warning','critical')) AS open_alerts
       FROM devices d
       LEFT JOIN LATERAL (
         SELECT id, collected_at, health, security FROM telemetry_snapshots
          WHERE device_id = d.id ORDER BY collected_at DESC LIMIT 1) t ON true
      WHERE d.user_id = $1 AND ($2::uuid IS NULL OR d.id = $2)
      ORDER BY d.created_at`,
    [userId, deviceId ?? null],
  );
  const now = new Date();
  return rows.map((r) => ({
    id: r.id, name: r.name, platform: r.platform, manufacturer: r.manufacturer, model: r.model,
    osVersion: r.os_version, osBuild: r.os_build, agentVersion: r.agent_version,
    status: r.status, state: deviceState(r, now), enrolledAt: r.created_at, lastSeenAt: r.last_seen_at,
    lastCollectedAt: r.collected_at, health: r.health, security: r.security, openAlerts: r.open_alerts,
  }));
}
