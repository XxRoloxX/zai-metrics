import { readdir, readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { log } from './logger.ts';

export const pool = new pg.Pool({ max: 10, connectionTimeoutMillis: 5000 });
pool.on('error', (error) => log.error('idle database connection failed', { error: error.message }));

export async function transaction<T>(pool: pg.Pool, work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let failure: Error | undefined;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch((rollbackError: Error) => (failure = rollbackError));
    throw error;
  } finally {
    client.release(failure);
  }
}

/** Fails when the database cannot answer. */
export async function ping(): Promise<void> {
  await pool.query('SELECT 1');
}

export async function waitForDatabase(attempts = 30): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await ping();
      return;
    } catch (error) {
      if (attempt >= attempts) throw error;
      await sleep(1000);
    }
  }
}

/** Applies the SQL files in db/migrations that have not run yet, in name order. */
export async function migrate(): Promise<void> {
  const directory = new URL('../db/migrations/', import.meta.url);
  const files = (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort();

  await transaction(pool, async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(826026)');
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const applied = new Set((await client.query('SELECT name FROM schema_migrations')).rows.map((row) => row.name));
    for (const name of files.filter((file) => !applied.has(file))) {
      await client.query(await readFile(new URL(name, directory), 'utf8'));
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [name]);
      log.info('migration applied', { name });
    }
  });
}
