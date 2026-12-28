import { HttpError } from '../http/problem.ts';
import { createRouter } from '../http/router.ts';
import { log } from '../logger.ts';
import { allow } from '../middleware/negotiate.ts';

export function healthRoutes(ping: () => Promise<void>) {
  const router = createRouter();

  router
    .route('/')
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
