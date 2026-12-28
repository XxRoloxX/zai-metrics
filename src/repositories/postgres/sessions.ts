import type pg from 'pg';
import type { SessionRepository } from '../types.ts';

export function postgresSessions(pool: pg.Pool): SessionRepository {
  return {
    async create(tokenHash, userId, ttlSeconds) {
      await pool.query('DELETE FROM sessions WHERE expires_at <= now()');
      await pool.query(
        'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))',
        [tokenHash, userId, ttlSeconds],
      );
    },

    async findUserId(tokenHash) {
      const { rows } = await pool.query<{ userId: number }>(
        'SELECT user_id AS "userId" FROM sessions WHERE token_hash = $1 AND expires_at > now()',
        [tokenHash],
      );
      return rows[0]?.userId ?? null;
    },

    async remove(tokenHash) {
      await pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    },
  };
}
