import { requireAdmin } from '../auth.ts';
import { config } from '../config.ts';
import { hashPassword, randomSecret, sha256, verifyPassword } from '../crypto.ts';
import { pool, transaction } from '../db.ts';
import { HttpError, unauthorized } from '../http/problem.ts';
import type { Route } from '../http/router.ts';
import { Validator } from '../http/validation.ts';
import { log } from '../logger.ts';

const MAX_PASSWORD = 200;

// Verified when the user does not exist, so both failures take the same time.
const dummyHash = await hashPassword(randomSecret());

export const authRoutes: Route[] = [
  {
    method: 'POST',
    path: /^\/api\/auth\/login$/,
    async handler({ json }) {
      const body = await json();
      const { username, password } = body;
      const check = new Validator(body);
      if (typeof username !== 'string') check.invalid('username', 'must be a string', null);
      if (typeof password !== 'string') check.invalid('password', 'must be a string', null);
      check.check();

      const usable = !(username as string).includes('\0') && (password as string).length <= MAX_PASSWORD;
      const { rows } = usable
        ? await pool.query('SELECT id, password_hash FROM users WHERE username = $1', [username])
        : { rows: [] };
      const valid = await verifyPassword(usable ? (password as string) : '', rows[0]?.password_hash ?? dummyHash);
      if (!rows[0] || !valid) {
        log.warn('failed login');
        throw unauthorized('Wrong username or password');
      }

      const accessToken = randomSecret();
      await pool.query('DELETE FROM sessions WHERE expires_at <= now()');
      await pool.query(
        'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(secs => $3))',
        [sha256(accessToken), rows[0].id, config.tokenTtlSeconds],
      );
      return { status: 200, body: { accessToken, tokenType: 'Bearer', expiresIn: config.tokenTtlSeconds } };
    },
  },
  {
    method: 'POST',
    path: /^\/api\/auth\/logout$/,
    async handler({ request }) {
      const session = await requireAdmin(request);
      await pool.query('DELETE FROM sessions WHERE token_hash = $1', [session.tokenHash]);
      return { status: 204 };
    },
  },
  {
    method: 'PUT',
    path: /^\/api\/auth\/password$/,
    async handler({ request, json }) {
      const session = await requireAdmin(request);
      const body = await json();
      const { currentPassword, newPassword } = body;
      const check = new Validator(body);
      if (typeof currentPassword !== 'string') check.invalid('currentPassword', 'must be a string', null);
      if (typeof newPassword !== 'string') check.invalid('newPassword', 'must be a string', null);
      else if (newPassword.length < 8 || newPassword.length > MAX_PASSWORD) {
        check.rule('newPassword', `must have 8 to ${MAX_PASSWORD} characters`);
      }
      check.check();

      const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [session.userId]);
      const current = currentPassword as string;
      if (current.length > MAX_PASSWORD || !(await verifyPassword(current, rows[0].password_hash))) {
        throw new HttpError(403, 'The current password is wrong');
      }
      const hash = await hashPassword(newPassword as string);
      await transaction(pool, async (client) => {
        await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, session.userId]);
        // Every other session of this user ends.
        await client.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [
          session.userId,
          session.tokenHash,
        ]);
      });
      return { status: 204 };
    },
  },
];
