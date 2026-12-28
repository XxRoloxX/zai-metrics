import type { IncomingMessage } from 'node:http';
import { sha256 } from '../crypto.ts';
import type { SensorIdentity } from '../domain.ts';
import { HttpError, notFound, unauthorized } from '../http/problem.ts';
import type { Route } from '../http/router.ts';
import { MAX_INT4, parseTimestamp, pathId, Validator } from '../http/validation.ts';
import { log } from '../logger.ts';
import type { MeasurementFilter, MeasurementRepository, SensorRepository } from '../repositories/types.ts';

const MAX_FUTURE_MS = 5 * 60_000;

const badKey = () => unauthorized('A valid sensor API key is required in the X-API-Key header');

async function requireSensor(request: IncomingMessage, sensors: SensorRepository): Promise<SensorIdentity> {
  const key = request.headers['x-api-key'];
  if (typeof key !== 'string' || !key) throw badKey();
  const sensor = await sensors.findByKeyHash(sha256(key));
  if (!sensor) throw badKey();
  return sensor;
}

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

export function measurementRoutes(measurements: MeasurementRepository, sensors: SensorRepository): Route[] {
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

  return [
    {
      method: 'GET',
      path: /^\/api\/measurements$/,
      async handler({ url }) {
        return { status: 200, body: await measurements.list(parseFilter(url.searchParams)) };
      },
    },
    {
      method: 'POST',
      path: /^\/api\/measurements$/,
      async handler({ request, json }) {
        const sensor = await requireSensor(request, sensors);
        try {
          const measurement = await store(sensor, await json());
          return { status: 201, body: measurement, headers: { Location: `/api/measurements/${measurement.id}` } };
        } catch (error) {
          if (error instanceof HttpError) {
            log.warn('measurement rejected', {
              sensorId: sensor.id,
              seriesId: sensor.seriesId,
              status: error.status,
              reason: error.message,
            });
          }
          throw error;
        }
      },
    },
    {
      method: 'GET',
      path: /^\/api\/measurements\/([^/]+)$/,
      async handler({ params }) {
        const id = pathId(params[0], 'Measurement', Number.MAX_SAFE_INTEGER);
        const measurement = await measurements.find(id);
        if (!measurement) throw notFound('Measurement not found');
        return { status: 200, body: measurement };
      },
    },
  ];
}
