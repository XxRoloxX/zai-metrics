import type { ErrorRequestHandler } from 'express';
import type { SensorIdentity } from '../domain.ts';
import { HttpError, notFound } from '../http/problem.ts';
import { createRouter } from '../http/router.ts';
import { MAX_INT4, parseTimestamp, pathId, Validator } from '../http/validation.ts';
import { log } from '../logger.ts';
import { badKey, sensorGuard } from '../middleware/auth.ts';
import { jsonBody } from '../middleware/body.ts';
import { toHttpError } from '../middleware/errors.ts';
import { allow } from '../middleware/negotiate.ts';
import type { MeasurementFilter, MeasurementRepository, SensorRepository } from '../repositories/types.ts';

const MAX_FUTURE_MS = 5 * 60_000;

function parseMeasurement(body: Record<string, unknown>) {
  const check = new Validator(body);
  const value = check.number('value');
  let measuredAt = new Date();
  if (body.timestamp !== undefined) {
    const parsed = typeof body.timestamp === 'string' ? parseTimestamp(body.timestamp) : null;
    if (!parsed) check.invalid('timestamp', 'must be ISO 8601 with a time zone', null);
    else if (parsed.getTime() > Date.now() + MAX_FUTURE_MS) {
      check.rule('timestamp', 'must not be more than 5 minutes in the future');
    } else measuredAt = parsed;
  }
  check.check();
  return { value, measuredAt };
}

const badQuery = (field: string, message: string) =>
  new HttpError(400, `${field} ${message}`, { errors: [{ field, message }] });

function parseSeriesIds(raw: string | null): number[] | undefined {
  if (raw === null) return undefined;
  const parts = raw.split(',').map((part) => part.trim());
  if (!parts.every((part) => /^\d+$/.test(part))) throw badQuery('series', 'must be a comma-separated list of identifiers');
  // Identifiers too large for the database cannot exist, so they match nothing.
  return parts.map(Number).filter((id) => id <= MAX_INT4);
}

function parseTime(query: URLSearchParams, name: 'from' | 'to'): Date | undefined {
  const raw = query.get(name);
  if (raw === null) return undefined;
  const time = parseTimestamp(raw);
  if (!time) throw badQuery(name, 'must be ISO 8601 with a time zone');
  return time;
}

function parseFilter(query: URLSearchParams): MeasurementFilter {
  const seriesIds = parseSeriesIds(query.get('series'));
  const from = parseTime(query, 'from');
  const to = parseTime(query, 'to');

  const sort = query.get('sort') ?? 'timestamp';
  if (sort !== 'timestamp' && sort !== '-timestamp') throw badQuery('sort', 'must be timestamp or -timestamp');

  const rawLimit = query.get('limit') ?? '1000';
  const limit = Number(rawLimit);
  if (!/^\d+$/.test(rawLimit) || limit < 1 || limit > 10_000) throw badQuery('limit', 'must be between 1 and 10000');

  return { seriesIds, from, to, newestFirst: sort === '-timestamp', limit };
}

/** Rejected results go to the error log (F4). */
const logRejection: ErrorRequestHandler = (error, _req, res, next) => {
  const { sensor } = res.locals;
  const { status, message } = toHttpError(error);
  if (sensor && status < 500) {
    log.warn('measurement rejected', { sensorId: sensor.id, seriesId: sensor.seriesId, status, reason: message });
  }
  next(error);
};

export function measurementRoutes(measurements: MeasurementRepository, sensors: SensorRepository) {
  const router = createRouter();
  const sensorOnly = sensorGuard(sensors);

  async function store(sensor: SensorIdentity, body: Record<string, unknown>) {
    const { value, measuredAt } = parseMeasurement(body);
    const result = await measurements.add(sensor, value, measuredAt);
    if (result === 'sensor-gone') throw badKey();
    if ('outOfRange' in result) {
      const { minValue, maxValue } = result.outOfRange;
      const message = `${value} is outside the allowed range [${minValue}, ${maxValue}] of the series`;
      throw new HttpError(422, `value ${message}`, { errors: [{ field: 'value', message }] });
    }
    return result;
  }

  router
    .route('/')
    .all(allow('GET', 'POST'))
    .get(async (req, res) => {
      // Not req.query: a repeated parameter must not turn into an array.
      const query = new URL(req.originalUrl, 'http://localhost').searchParams;
      res.json(await measurements.list(parseFilter(query)));
    })
    .post(sensorOnly, ...jsonBody, async (req, res) => {
      const measurement = await store(res.locals.sensor!, req.body);
      res.status(201).location(`/api/measurements/${measurement.id}`).json(measurement);
    });

  router
    .route('/:id')
    .all(allow('GET'))
    .get(async (req, res) => {
      const id = pathId(req.params.id, 'Measurement', Number.MAX_SAFE_INTEGER);
      const measurement = await measurements.find(id);
      if (!measurement) throw notFound('Measurement not found');
      res.json(measurement);
    });

  router.use(logRejection);
  return router;
}
