import type { FastifyRequest } from 'fastify';
import type { Queryable } from './db.js';

export interface AuditEntry {
  ownerId: string;
  actorType: 'user' | 'device' | 'system';
  actorId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
}

export async function audit(db: Queryable, entry: AuditEntry, req?: FastifyRequest): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (owner_id, actor_type, actor_id, action, target_type, target_id, ip, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      entry.ownerId,
      entry.actorType,
      entry.actorId ?? null,
      entry.action,
      entry.targetType ?? null,
      entry.targetId ?? null,
      req?.ip ?? null,
      req ? (req.headers['user-agent'] ?? null) : null,
    ],
  );
}
