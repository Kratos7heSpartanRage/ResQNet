import type { Pool, PoolClient } from 'pg';

export const LOCK_KEYS = {
  MIGRATIONS: 41001,
  HEARTBEAT_WORKER: 41002,
  ORPHAN_MEDIA_CLEANUP: 41003,
} as const;

export async function withAdvisoryLock<T>(
  pool: Pool,
  lockKey: number,
  blocking: boolean,
  fn: (client: PoolClient) => Promise<T>,
): Promise<{ acquired: boolean; result?: T }> {
  const client = await pool.connect();
  let acquired = false;

  try {
    if (blocking) {
      await client.query('SELECT pg_advisory_lock($1)', [lockKey]);
      acquired = true;
    } else {
      const res = await client.query<{ locked: boolean }>(
        'SELECT pg_try_advisory_lock($1) AS locked',
        [lockKey],
      );
      acquired = res.rows[0]?.locked === true;
    }

    if (!acquired) {
      return { acquired: false };
    }

    const result = await fn(client);
    return { acquired: true, result };
  } finally {
    if (acquired) {
      await client.query('SELECT pg_advisory_unlock($1)', [lockKey]).catch(() => undefined);
    }
    client.release();
  }
}
