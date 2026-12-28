import express from 'express';
import { authenticate } from './middleware/auth.ts';
import { sendProblem, unknownPath } from './middleware/errors.ts';
import { securityHeaders } from './middleware/headers.ts';
import type {
  MeasurementRepository,
  SensorRepository,
  SeriesRepository,
  SessionRepository,
  UserRepository,
} from './repositories/types.ts';
import { authRoutes } from './routes/auth.ts';
import { healthRoutes } from './routes/health.ts';
import { measurementRoutes } from './routes/measurements.ts';
import { sensorRoutes } from './routes/sensors.ts';
import { seriesRoutes } from './routes/series.ts';

export interface Dependencies {
  ping: () => Promise<void>;
  users: UserRepository;
  sessions: SessionRepository;
  series: SeriesRepository;
  sensors: SensorRepository;
  measurements: MeasurementRepository;
}

export function createApp({ ping, users, sessions, series, sensors, measurements }: Dependencies) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.set('case sensitive routing', true);

  app.use(securityHeaders);
  app.use('/api/health', healthRoutes(ping));
  // After the health check, which must not depend on a session lookup.
  app.use(authenticate(sessions));
  app.use('/api/auth', authRoutes(users, sessions));
  app.use('/api/series', seriesRoutes(series));
  app.use('/api/sensors', sensorRoutes(sensors));
  app.use('/api/measurements', measurementRoutes(measurements, sensors));
  app.use(unknownPath, sendProblem);
  return app;
}
