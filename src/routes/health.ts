import { HttpError } from '../http/problem.ts';
import type { Route } from '../http/router.ts';
import { log } from '../logger.ts';

export function healthRoutes(ping: () => Promise<void>): Route[] {
  return [
    {
      method: 'GET',
      path: /^\/api\/health$/,
      async handler() {
        try {
          await ping();
        } catch (error) {
          log.error('health check failed', { error: (error as Error).message });
          throw new HttpError(503, 'The database is not available');
        }
        return { status: 200, body: { status: 'ok' } };
      },
    },
  ];
}
