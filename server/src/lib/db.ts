import pg from 'pg';

export type Db = pg.Pool;
export type Queryable = pg.Pool | pg.PoolClient;

/**
 * Connection pool. Works with local PostgreSQL and with hosted services such as Neon
 * (use a connection string with ?sslmode=require).
 */
export function createPool(connectionString: string, onError: (e: Error) => void = (e) => console.error('database pool error:', e.message)): Db {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    // Close idle connections before a serverless database (Neon) suspends and drops them.
    idleTimeoutMillis: 10_000,
    // Allow for a suspended Neon compute waking up (usually a few hundred ms, sometimes seconds).
    connectionTimeoutMillis: 15_000,
  });
  // An idle connection closed by the server must not crash the process; the pool replaces it.
  pool.on('error', onError);
  return pool;
}

export async function withTx<T>(db: Db, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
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
