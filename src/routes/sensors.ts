import { requireAdmin } from '../auth.ts';
import { randomSecret, sha256 } from '../crypto.ts';
import { pool } from '../db.ts';
import { HttpError, notFound } from '../http/problem.ts';
import type { Route } from '../http/router.ts';
import { parseId, Validator } from '../http/validation.ts';

const COLUMNS =
  'id, name, series_id AS "seriesId", created_at AS "createdAt", last_measurement_at AS "lastMeasurementAt"';

function sensorId(raw: string | undefined): number {
  const id = parseId(raw ?? '');
  if (id === null) throw notFound('Sensor not found');
  return id;
}

const unknownSeries = () =>
  new HttpError(422, 'seriesId does not point to an existing series', {
    errors: [{ field: 'seriesId', message: 'does not exist' }],
  });

export const sensorRoutes: Route[] = [
  {
    method: 'GET',
    path: /^\/api\/sensors$/,
    async handler({ request }) {
      await requireAdmin(request);
      const { rows } = await pool.query(`SELECT ${COLUMNS} FROM sensors WHERE revoked_at IS NULL ORDER BY id`);
      return { status: 200, body: rows };
    },
  },
  {
    method: 'POST',
    path: /^\/api\/sensors$/,
    async handler({ request, json }) {
      await requireAdmin(request);
      const body = await json();
      const check = new Validator(body);
      const name = check.text('name', 1, 100);
      const raw = body.seriesId;
      const isId = Number.isInteger(raw) || (typeof raw === 'string' && raw !== '');
      if (!isId) check.invalid('seriesId', 'must be an identifier', null);
      check.check();

      const seriesId = parseId(String(raw));
      if (seriesId === null) throw unknownSeries();
      const apiKey = randomSecret();
      try {
        const { rows } = await pool.query(
          `INSERT INTO sensors (series_id, name, key_hash) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
          [seriesId, name, sha256(apiKey)],
        );
        // The only response that ever contains the key.
        return { status: 201, body: { ...rows[0], apiKey }, headers: { Location: `/api/sensors/${rows[0].id}` } };
      } catch (error) {
        if ((error as { code?: string }).code === '23503') throw unknownSeries();
        throw error;
      }
    },
  },
  {
    method: 'GET',
    path: /^\/api\/sensors\/([^/]+)$/,
    async handler({ request, params }) {
      await requireAdmin(request);
      const { rows } = await pool.query(`SELECT ${COLUMNS} FROM sensors WHERE id = $1 AND revoked_at IS NULL`, [
        sensorId(params[0]),
      ]);
      if (!rows[0]) throw notFound('Sensor not found');
      return { status: 200, body: rows[0] };
    },
  },
  {
    method: 'DELETE',
    path: /^\/api\/sensors\/([^/]+)$/,
    async handler({ request, params }) {
      await requireAdmin(request);
      const { rowCount } = await pool.query(
        'UPDATE sensors SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL',
        [sensorId(params[0])],
      );
      if (!rowCount) throw notFound('Sensor not found');
      return { status: 204 };
    },
  },
];
