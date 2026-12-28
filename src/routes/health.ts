import { allow, createRouter } from '../http/middleware.ts';
import { HttpError } from '../http/problem.ts';
import { log } from '../logger.ts';

export function healthRoutes(ping: () => Promise<void>) {
  const router = createRouter();

  router
    .route('/api/health')
    .all(allow('GET'))
    .get(async (_req, res) => {
      try {
        await ping();
      } catch (error) {
        log.error('health check failed', { error: (error as Error).message });
        throw new HttpError(503, 'The database is not available');
      }
      res.json({ status: 'ok' });
    });

  return router;
}
