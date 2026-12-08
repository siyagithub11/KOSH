import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { requireUser } from '../lib/auth.js';
import { notFound } from '../lib/errors.js';

export const alertRoutes: FastifyPluginAsync = async (app) => {
  const { db } = app.deps;

  app.get<{ Querystring: { status?: string } }>('/alerts', async (req) => {
    const s = requireUser(req);
    const status = z.enum(['open', 'resolved', 'all']).default('open').parse(req.query.status);
    const { rows } = await db.query(
      `SELECT a.id, a.device_id, d.name AS device_name, a.kind, a.severity, a.title, a.body, a.created_at, a.resolved_at
         FROM alerts a LEFT JOIN devices d ON d.id = a.device_id
        WHERE a.user_id = $1
          AND ($2 = 'all' OR ($2 = 'open' AND a.resolved_at IS NULL) OR ($2 = 'resolved' AND a.resolved_at IS NOT NULL))
        ORDER BY a.resolved_at IS NOT NULL, a.created_at DESC LIMIT 200`, [s.userId, status]);
    return {
      alerts: rows.map((r) => ({
        id: r.id, deviceId: r.device_id, deviceName: r.device_name, kind: r.kind, severity: r.severity,
        title: r.title, body: r.body, createdAt: r.created_at, resolvedAt: r.resolved_at,
      })),
    };
  });

  /** Dismiss an alert. A rule-based alert reopens on the next report if the problem is still there. */
  app.post<{ Params: { id: string } }>('/alerts/:id/dismiss', async (req) => {
    const s = requireUser(req);
    const id = z.string().uuid().safeParse(req.params.id);
    if (!id.success) throw notFound('Alert not found.');
    const { rowCount } = await db.query(
      'UPDATE alerts SET resolved_at = now() WHERE id = $1 AND user_id = $2 AND resolved_at IS NULL', [id.data, s.userId]);
    if (!rowCount) throw notFound('Alert not found or already closed.');
    return { ok: true };
  });
};
