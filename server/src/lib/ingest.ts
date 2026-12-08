import type pg from 'pg';
import { evaluateRules, RULE_KINDS } from './alertRules.js';
import type { Category, Telemetry } from './schemas.js';
import type { DeviceAuth } from './auth.js';

export interface IngestResult {
  stored: Category[];
  ignored: Category[];
  alertsOpened: string[];
  alertsResolved: string[];
}

/** Stores one telemetry report, keeping only the categories the owner has consented to. */
export async function ingestTelemetry(
  tx: pg.PoolClient, device: DeviceAuth, t: Telemetry, consents: Record<Category, boolean>,
): Promise<IngestResult> {
  const stored: Category[] = ['health'];
  const ignored: Category[] = [];
  const security = t.security && consents.security ? t.security : undefined;
  if (t.security) (security ? stored : ignored).push('security');

  await tx.query(
    'INSERT INTO telemetry_snapshots (device_id, collected_at, health, security) VALUES ($1, $2, $3, $4)',
    [device.deviceId, t.collectedAt, JSON.stringify(t.health), security ? JSON.stringify(security) : null],
  );
  await tx.query(
    `UPDATE devices SET agent_version = $2, os_version = COALESCE($3, os_version), os_build = COALESCE($4, os_build)
      WHERE id = $1`, [device.deviceId, t.agentVersion, t.osVersion ?? null, t.osBuild ?? null]);

  if (t.apps) {
    if (consents.apps) {
      stored.push('apps');
      const keys = t.apps.map((a) => a.key);
      await tx.query('DELETE FROM installed_apps WHERE device_id = $1 AND NOT (app_key = ANY($2::text[]))', [device.deviceId, keys]);
      if (t.apps.length) {
        await tx.query(
          `INSERT INTO installed_apps (device_id, app_key, name, publisher, version, installed_at, updated_at,
                                       size_bytes, is_system, starts_at_login, permissions, last_reported_at)
           SELECT $1, x.key, x.name, x.publisher, x.version, x."installedAt", x."updatedAt", x."sizeBytes",
                  COALESCE(x."isSystem", false), x."startsAtLogin",
                  COALESCE(ARRAY(SELECT jsonb_array_elements_text(x.permissions)), '{}'), now()
             FROM jsonb_to_recordset($2::jsonb) AS x(key text, name text, publisher text, version text,
                  "installedAt" timestamptz, "updatedAt" timestamptz, "sizeBytes" bigint, "isSystem" boolean,
                  "startsAtLogin" boolean, permissions jsonb)
           ON CONFLICT (device_id, app_key) DO UPDATE SET
             name = EXCLUDED.name, publisher = EXCLUDED.publisher, version = EXCLUDED.version,
             installed_at = EXCLUDED.installed_at, updated_at = EXCLUDED.updated_at, size_bytes = EXCLUDED.size_bytes,
             is_system = EXCLUDED.is_system, starts_at_login = EXCLUDED.starts_at_login,
             permissions = EXCLUDED.permissions, last_reported_at = now()`,
          [device.deviceId, JSON.stringify(t.apps)],
        );
      }
    } else ignored.push('apps');
  }

  if (t.usage) {
    if (consents.usage) {
      stored.push('usage');
      if (t.usage.length) {
        await tx.query(
          `INSERT INTO app_usage_daily (device_id, app_key, day, foreground_seconds, launches, last_used_at)
           SELECT $1, x."appKey", x.day, x."foregroundSeconds", COALESCE(x.launches, 0), x."lastUsedAt"
             FROM jsonb_to_recordset($2::jsonb) AS x("appKey" text, day date, "foregroundSeconds" int, launches int, "lastUsedAt" timestamptz)
           ON CONFLICT (device_id, app_key, day) DO UPDATE SET
             foreground_seconds = EXCLUDED.foreground_seconds, launches = EXCLUDED.launches,
             last_used_at = GREATEST(app_usage_daily.last_used_at, EXCLUDED.last_used_at)`,
          [device.deviceId, JSON.stringify(t.usage)],
        );
      }
    } else ignored.push('usage');
  }

  // Reconcile rule-based alerts against this report.
  const candidates = evaluateRules(device.name, device.platform, t.health, security);
  const { rows: open } = await tx.query(
    'SELECT id, kind FROM alerts WHERE device_id = $1 AND resolved_at IS NULL AND kind = ANY($2::text[])',
    [device.deviceId, RULE_KINDS as unknown as string[]]);
  const openKinds = new Set(open.map((o) => o.kind));
  const nowKinds = new Set(candidates.map((c) => c.kind));
  const alertsOpened: string[] = [];
  for (const c of candidates) {
    if (openKinds.has(c.kind)) {
      await tx.query('UPDATE alerts SET title = $3, body = $4, severity = $5 WHERE device_id = $1 AND kind = $2 AND resolved_at IS NULL',
        [device.deviceId, c.kind, c.title, c.body, c.severity]);
    } else {
      await tx.query('INSERT INTO alerts (user_id, device_id, kind, severity, title, body) VALUES ($1, $2, $3, $4, $5, $6)',
        [device.userId, device.deviceId, c.kind, c.severity, c.title, c.body]);
      alertsOpened.push(c.kind);
    }
  }
  const alertsResolved = [...openKinds].filter((k) => !nowKinds.has(k));
  if (alertsResolved.length) {
    await tx.query('UPDATE alerts SET resolved_at = now() WHERE device_id = $1 AND resolved_at IS NULL AND kind = ANY($2::text[])',
      [device.deviceId, alertsResolved]);
  }
  // A report means the device is back: close any offline alert.
  await tx.query(`UPDATE alerts SET resolved_at = now() WHERE device_id = $1 AND kind = 'device_offline' AND resolved_at IS NULL`, [device.deviceId]);

  return { stored, ignored, alertsOpened, alertsResolved };
}
