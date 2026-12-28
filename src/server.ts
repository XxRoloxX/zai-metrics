import { once } from 'node:events';
import { createServer } from 'node:http';
import { adminGuard, sensorGuard } from './auth.ts';
import { ensureAdmin } from './bootstrap.ts';
import { config } from './config.ts';
import { migrate, ping, pool, waitForDatabase } from './db.ts';
import { createApp } from './http/app.ts';
import { log } from './logger.ts';
import { postgresMeasurements } from './repositories/postgres/measurements.ts';
import { postgresSensors } from './repositories/postgres/sensors.ts';
import { postgresSeries } from './repositories/postgres/series.ts';
import { postgresSessions } from './repositories/postgres/sessions.ts';
import { postgresUsers } from './repositories/postgres/users.ts';
import { authRoutes } from './routes/auth.ts';
import { healthRoutes } from './routes/health.ts';
import { measurementRoutes } from './routes/measurements.ts';
import { sensorRoutes } from './routes/sensors.ts';
import { seriesRoutes } from './routes/series.ts';

const users = postgresUsers(pool);
const sessions = postgresSessions(pool);
const series = postgresSeries(pool);
const sensors = postgresSensors(pool);
const measurements = postgresMeasurements(pool);
const requireAdmin = adminGuard(sessions);
const requireSensor = sensorGuard(sensors);

await waitForDatabase();
await migrate();
await ensureAdmin(users);

const app = createApp([
  healthRoutes(ping),
  authRoutes(users, sessions, requireAdmin),
  seriesRoutes(series, requireAdmin),
  sensorRoutes(sensors, requireAdmin),
  measurementRoutes(measurements, requireSensor),
]);
const server = createServer(app);
server.listen(config.port, () => log.info('listening', { port: config.port }));

async function shutDown(signal: string) {
  log.info('shutting down', { signal });
  server.close();
  await once(server, 'close');
  await pool.end();
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, shutDown);
