import type { FastifyBaseLogger } from 'fastify';
import type { Pool } from 'pg';
import type { WsServerEvent } from '@samplewave-51bit/dispatch-core';
import { LOCK_KEYS, withAdvisoryLock } from '../db/advisoryLock.js';
import { runGridReadinessCheck } from '../modules/grids/gridService.js';

export async function sweepStaleResponders(
  pool: Pool,
  emitToOps: (event: WsServerEvent) => void,
): Promise<number> {
  const staleRes = await pool.query<{ user_id: string }>(
    `UPDATE responder_profiles rp
     SET operational_status = 'OFFLINE'
     WHERE rp.operational_status IN ('AVAILABLE', 'RETURNING', 'ON_BREAK')
       AND (rp.last_seen_at IS NULL OR rp.last_seen_at < NOW() - INTERVAL '90 seconds')
       AND NOT EXISTS (
         SELECT 1 FROM incident_assignments ia
         WHERE ia.responder_id = rp.user_id AND ia.status = 'ACTIVE'
       )
     RETURNING rp.user_id`,
  );

  const count = staleRes.rowCount ?? 0;
  if (count > 0) {
    await runGridReadinessCheck(pool, emitToOps);
  }
  return count;
}

export async function runPeriodicMaintenance(pool: Pool): Promise<{
  orphanMediaCleaned: number;
  piiScrubbed: number;
}> {
  const orphanRes = await pool.query(
    `DELETE FROM incident_media
     WHERE upload_status = 'PENDING'
       AND created_at < NOW() - INTERVAL '1 hour'`,
  );
  const piiRes = await pool.query(
    `UPDATE incidents
     SET bystander_phone_temp = NULL
     WHERE status IN ('RESOLVED', 'CANCELLED', 'FALSE_ALARM')
       AND resolved_at IS NOT NULL
       AND resolved_at < NOW() - INTERVAL '30 days'
       AND bystander_phone_temp IS NOT NULL`,
  );

  return {
    orphanMediaCleaned: orphanRes.rowCount ?? 0,
    piiScrubbed: piiRes.rowCount ?? 0,
  };
}

export function startHeartbeatWorker(
  pool: Pool,
  emitToOps: (event: WsServerEvent) => void,
  logger: FastifyBaseLogger,
  intervalMs = 30_000,
): () => void {
  let tickCount = 0;

  const timer = setInterval(() => {
    tickCount += 1;
    withAdvisoryLock(pool, LOCK_KEYS.HEARTBEAT_WORKER, false, async () => {
      await sweepStaleResponders(pool, emitToOps);
      // Run maintenance every 20 ticks (~10 minutes)
      if (tickCount % 20 === 0) {
        await runPeriodicMaintenance(pool);
      }
    }).catch((err) => {
      logger.error({ err }, 'Heartbeat worker tick failed');
    });
  }, intervalMs);

  timer.unref();
  return () => clearInterval(timer);
}
