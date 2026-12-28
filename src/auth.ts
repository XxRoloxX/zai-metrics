import type { IncomingMessage } from 'node:http';
import { sha256 } from './crypto.ts';
import { pool } from './db.ts';
import { unauthorized } from './http/problem.ts';

export interface Session {
  userId: number;
  tokenHash: Buffer;
}

export type RequireAdmin = typeof requireAdmin;

/** Guards administrator operations: a valid, unexpired bearer token or 401. */
export async function requireAdmin(request: IncomingMessage): Promise<Session> {
  const token = /^Bearer ([A-Za-z0-9_-]+)$/.exec(request.headers.authorization ?? '')?.[1];
  if (!token) throw unauthorized('A bearer token is required');
  const tokenHash = sha256(token);
  const { rows } = await pool.query('SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()', [
    tokenHash,
  ]);
  if (!rows[0]) throw unauthorized('The token is invalid or has expired');
  return { userId: rows[0].user_id, tokenHash };
}
