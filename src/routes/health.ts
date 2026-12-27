import { pool } from '../db.ts';
import { HttpError } from '../http/problem.ts';
import type { Route } from '../http/router.ts';
import { log } from '../logger.ts';

export const healthRoutes: Route[] = [
  {
    method: 'GET',
    path: /^\/api\/health$/,
    async handler() {
      try {
        await pool.query('SELECT 1');
      } catch (error) {
        log.error('health check failed', { error: (error as Error).message });
        throw new HttpError(503, 'The database is not available');
      }
      return { status: 200, body: { status: 'ok' } };
    },
  },
];
