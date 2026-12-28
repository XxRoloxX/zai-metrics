import type { IncomingMessage } from 'node:http';
import { sha256 } from '../crypto.ts';
import { pool, transaction } from '../db.ts';
import type { SensorIdentity } from '../domain.ts';
import { HttpError, notFound, unauthorized } from '../http/problem.ts';
import type { Route } from '../http/router.ts';
import { MAX_INT4, parseId, parseTimestamp, Validator } from '../http/validation.ts';
import { log } from '../logger.ts';
import type { SensorRepository } from '../repositories/types.ts';

const COLUMNS = 'id, series_id AS "seriesId", sensor_id AS "sensorId", value, measured_at AS "timestamp"';
const MAX_FUTURE_MS = 5 * 60_000;

// bigint arrives from PostgreSQL as a string.
const toMeasurement = (row: Record<string, unknown>) => ({ ...row, id: Number(row.id) });

const badKey = () => unauthorized('A valid sensor API key is required in the X-API-Key header');

async function requireSensor(request: IncomingMessage, sensors: SensorRepository): Promise<SensorIdentity> {
  const key = request.headers['x-api-key'];
  if (typeof key !== 'string' || !key) throw badKey();
  const sensor = await sensors.findByKeyHash(sha256(key));
  if (!sensor) throw badKey();
  return sensor;
}

async function store(sensor: SensorIdentity, body: Record<string, unknown>) {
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

  return transaction(pool, async (client) => {
    // Lock order: series first, then sensor. It matches deleting a series.
    const series = await client.query('SELECT min_value, max_value FROM series WHERE id = $1 FOR SHARE', [
      sensor.seriesId,
    ]);
    // Fails if the sensor was deregistered in the meantime.
    const active = await client.query(
      'UPDATE sensors SET last_measurement_at = now() WHERE id = $1 AND revoked_at IS NULL',
      [sensor.id],
    );
    if (!series.rowCount || !active.rowCount) throw badKey();

    const { min_value: min, max_value: max } = series.rows[0];
    if (value < min || value > max) {
      const message = `${value} is outside the allowed range [${min}, ${max}] of the series`;
      throw new HttpError(422, `value ${message}`, { errors: [{ field: 'value', message }] });
    }
    const { rows } = await client.query(
      `INSERT INTO measurements (series_id, sensor_id, value, measured_at)
       VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
      [sensor.seriesId, sensor.id, value, measuredAt],
    );
    return toMeasurement(rows[0]);
  });
}

function parseQuery(query: URLSearchParams) {
  const conditions: string[] = [];
  const values: unknown[] = [];
  const where = (condition: string, value: unknown) => {
    values.push(value);
    conditions.push(condition.replace('?', `$${values.length}`));
  };
  const bad = (field: string, message: string) =>
    new HttpError(400, `${field} ${message}`, { errors: [{ field, message }] });

  const series = query.get('series');
  if (series !== null) {
    const parts = series.split(',').map((part) => part.trim());
    if (!parts.every((part) => /^\d+$/.test(part))) throw bad('series', 'must be a comma-separated list of identifiers');
    where('series_id = ANY(?::int[])', parts.map(Number).filter((id) => id <= MAX_INT4));
  }

  for (const [name, operator] of [['from', '>='], ['to', '<=']] as const) {
    const raw = query.get(name);
    if (raw === null) continue;
    const date = parseTimestamp(raw);
    if (!date) throw bad(name, 'must be ISO 8601 with a time zone');
    where(`measured_at ${operator} ?`, date);
  }

  const sort = query.get('sort') ?? 'timestamp';
  if (sort !== 'timestamp' && sort !== '-timestamp') throw bad('sort', 'must be timestamp or -timestamp');

  const rawLimit = query.get('limit') ?? '1000';
  const limit = Number(rawLimit);
  if (!/^\d+$/.test(rawLimit) || limit < 1 || limit > 10_000) throw bad('limit', 'must be between 1 and 10000');

  return { conditions, values, direction: sort === '-timestamp' ? 'DESC' : 'ASC', limit };
}

export function measurementRoutes(sensors: SensorRepository): Route[] {
  return [
    {
      method: 'GET',
      path: /^\/api\/measurements$/,
      async handler({ url }) {
        const { conditions, values, direction, limit } = parseQuery(url.searchParams);
        const filter = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const { rows } = await pool.query(
          `SELECT ${COLUMNS} FROM measurements ${filter}
           ORDER BY measured_at ${direction}, id ${direction} LIMIT $${values.length + 1}`,
          [...values, limit],
        );
        return { status: 200, body: rows.map(toMeasurement) };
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
        const id = parseId(params[0] ?? '', Number.MAX_SAFE_INTEGER);
        const { rows } =
          id === null ? { rows: [] } : await pool.query(`SELECT ${COLUMNS} FROM measurements WHERE id = $1`, [id]);
        if (!rows[0]) throw notFound('Measurement not found');
        return { status: 200, body: toMeasurement(rows[0]) };
      },
    },
  ];
}
