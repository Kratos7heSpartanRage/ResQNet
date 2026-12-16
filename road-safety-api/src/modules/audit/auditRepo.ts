import type { FastifyBaseLogger } from 'fastify';
import type { Pool, PoolClient } from 'pg';

export interface AuditLogInput {
  actorId?: string | null;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

export async function insertAuditLog(
  db: Pool | PoolClient,
  input: AuditLogInput,
): Promise<void> {
  await db.query(
    `INSERT INTO audit_logs (actor_id, actor_role, action, target_type, target_id, metadata, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
    [
      input.actorId ?? null,
      input.actorRole,
      input.action,
      input.targetType,
      input.targetId,
      JSON.stringify(input.metadata ?? {}),
      input.ipAddress ?? null,
    ],
  );
}

export function writeAuditNonBlocking(
  pool: Pool,
  logger: FastifyBaseLogger,
  input: AuditLogInput,
): void {
  insertAuditLog(pool, input).catch((err) => {
    logger.error({ err, action: input.action }, 'Failed to write audit log');
  });
}
