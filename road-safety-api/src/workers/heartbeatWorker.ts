import type { Pool } from 'pg';
import type { WsServerEvent } from '@samplewave-51bit/dispatch-core';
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

export function startHeartbeatWorker(
  pool: Pool,
  emitToOps: (event: WsServerEvent) => void,
  intervalMs = 30_000,
): () => void {
  const timer = setInterval(() => {
    sweepStaleResponders(pool, emitToOps).catch(() => {
      // Errors are non-fatal for periodic worker ticks
    });
  }, intervalMs);

  timer.unref();
  return () => clearInterval(timer);
}
