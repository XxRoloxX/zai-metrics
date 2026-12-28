import type pg from 'pg';
import { transaction } from '../../db.ts';
import type { UserRepository } from '../types.ts';

export function postgresUsers(pool: pg.Pool): UserRepository {
  return {
    async isEmpty() {
      const { rowCount } = await pool.query('SELECT 1 FROM users LIMIT 1');
      return !rowCount;
    },

    async create(username, passwordHash) {
      await pool.query('INSERT INTO users (username, password_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
        username,
        passwordHash,
      ]);
    },

    async findByUsername(username) {
      const { rows } = await pool.query<{ id: number; passwordHash: string }>(
        'SELECT id, password_hash AS "passwordHash" FROM users WHERE username = $1',
        [username],
      );
      return rows[0] ?? null;
    },

    async passwordHash(id) {
      const { rows } = await pool.query<{ passwordHash: string }>(
        'SELECT password_hash AS "passwordHash" FROM users WHERE id = $1',
        [id],
      );
      return rows[0]!.passwordHash;
    },

    changePassword(id, passwordHash, keepSession) {
      return transaction(pool, async (client) => {
        await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, id]);
        await client.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [id, keepSession]);
      });
    },
  };
}
