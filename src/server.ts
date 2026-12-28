import { createServer } from 'node:http';
import { requireAdmin } from './auth.ts';
import { config } from './config.ts';
import { ensureAdmin, migrate, pool, waitForDatabase } from './db.ts';
import { handle } from './http/router.ts';
import { log } from './logger.ts';
import { postgresMeasurements } from './repositories/postgres/measurements.ts';
import { postgresSensors } from './repositories/postgres/sensors.ts';
import { postgresSeries } from './repositories/postgres/series.ts';
import { authRoutes } from './routes/auth.ts';
import { healthRoutes } from './routes/health.ts';
import { measurementRoutes } from './routes/measurements.ts';
import { sensorRoutes } from './routes/sensors.ts';
import { seriesRoutes } from './routes/series.ts';

await waitForDatabase();
await migrate();
await ensureAdmin();

const series = postgresSeries(pool);
const sensors = postgresSensors(pool);
const measurements = postgresMeasurements(pool);

const server = createServer(
  handle([
    ...healthRoutes,
    ...authRoutes,
    ...seriesRoutes(series, requireAdmin),
    ...sensorRoutes(sensors, requireAdmin),
    ...measurementRoutes(measurements, sensors),
  ]),
);
server.listen(config.port, () => log.info('listening', { port: config.port }));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    log.info('shutting down', { signal });
    server.close(() => void pool.end().then(() => process.exit(0)));
    server.closeIdleConnections();
  });
}
