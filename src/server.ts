import { once } from 'node:events';
import { createApp } from './app.ts';
import { ensureAdmin } from './bootstrap.ts';
import { config } from './config.ts';
import { migrate, ping, pool, waitForDatabase } from './db.ts';
import { log } from './logger.ts';
import { postgresMeasurements } from './repositories/postgres/measurements.ts';
import { postgresSensors } from './repositories/postgres/sensors.ts';
import { postgresSeries } from './repositories/postgres/series.ts';
import { postgresSessions } from './repositories/postgres/sessions.ts';
import { postgresUsers } from './repositories/postgres/users.ts';

const users = postgresUsers(pool);

await waitForDatabase();
await migrate();
await ensureAdmin(users);

const app = createApp({
  ping,
  users,
  sessions: postgresSessions(pool),
  series: postgresSeries(pool),
  sensors: postgresSensors(pool),
  measurements: postgresMeasurements(pool),
});
const server = app.listen(config.port, (error) => {
  // Express passes a failure to listen, such as a taken port, to this callback.
  if (error) throw error;
  log.info('listening', { port: config.port });
});

async function shutDown(signal: string) {
  log.info('shutting down', { signal });
  server.close();
  await once(server, 'close');
  await pool.end();
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, shutDown);
