import type { Queryable } from '../lib/db.js';
import { OFFLINE_ALERT_HOURS } from '../lib/alertRules.js';
import { RETENTION } from '../routes/privacy.js';

/** Deletes data past its retention period. Returns rows removed per table. */
export async function runRetention(db: Queryable) {
  const t = await db.query(`DELETE FROM telemetry_snapshots WHERE collected_at < now() - make_interval(days => $1)`, [RETENTION.telemetryDays]);
  const u = await db.query(`DELETE FROM app_usage_daily WHERE day < (current_date - make_interval(months => $1))::date`, [RETENTION.usageMonths]);
  const a = await db.query(`DELETE FROM alerts WHERE resolved_at < now() - interval '13 months'`);
  const e = await db.query(`DELETE FROM enrollment_codes WHERE expires_at < now() - interval '1 day'`);
  const s = await db.query(`DELETE FROM sessions WHERE expires_at < now()`);
  const o = await db.query(`DELETE FROM oauth_states WHERE created_at < now() - interval '1 hour'`);
  return {
    telemetry: t.rowCount ?? 0, usage: u.rowCount ?? 0, alerts: a.rowCount ?? 0,
    enrollmentCodes: e.rowCount ?? 0, sessions: s.rowCount ?? 0, oauthStates: o.rowCount ?? 0,
  };
}

/** Opens a device_offline alert for active devices silent for OFFLINE_ALERT_HOURS. */
export async function runOfflineCheck(db: Queryable): Promise<number> {
  const { rowCount } = await db.query(
    `INSERT INTO alerts (user_id, device_id, kind, severity, title, body)
     SELECT d.user_id, d.id, 'device_offline', 'info',
            d.name || ' has not checked in for ' || floor(extract(epoch FROM now() - d.last_seen_at) / 3600)::int || ' hours',
            'It may be switched off or offline. If it is on, open the Kosh app on it to reconnect.'
       FROM devices d
      WHERE d.status = 'active' AND d.last_seen_at < now() - make_interval(hours => $1)
     ON CONFLICT (device_id, kind) WHERE resolved_at IS NULL DO NOTHING`, [OFFLINE_ALERT_HOURS]);
  return rowCount ?? 0;
}
