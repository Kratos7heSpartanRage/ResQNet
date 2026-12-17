import { Pool, type PoolClient } from 'pg';
import type { FastifyBaseLogger } from 'fastify';
import type { AppEnv } from '../config/env.js';

export function createPool(
  connectionString: string,
  env: Pick<AppEnv, 'PG_POOL_MAX' | 'PG_STATEMENT_TIMEOUT_MS' | 'PG_SSL'>,
  logger?: FastifyBaseLogger,
): Pool {
  const pool = new Pool({
    connectionString,
    max: env.PG_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: env.PG_STATEMENT_TIMEOUT_MS,
    idle_in_transaction_session_timeout: 5_000,
    ssl: env.PG_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
  });

  pool.on('error', (err) => {
    if (logger) {
      logger.error({ err }, 'Unexpected idle PostgreSQL client error');
    } else {
      console.error('Unexpected idle PostgreSQL client error:', err);
    }
  });

  return pool;
}

export async function withTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
