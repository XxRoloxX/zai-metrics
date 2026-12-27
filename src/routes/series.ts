import { requireAdmin } from '../auth.ts';
import { pool, transaction } from '../db.ts';
import { HttpError, notFound } from '../http/problem.ts';
import type { Route } from '../http/router.ts';
import { parseId, Validator } from '../http/validation.ts';

const COLUMNS = 'id, name, min_value AS "minValue", max_value AS "maxValue", color, icon, unit';

function seriesInput(body: Record<string, unknown>) {
  const check = new Validator(body);
  const name = check.text('name', 1, 100);
  const minValue = check.number('minValue');
  const maxValue = check.number('maxValue');
  const color = check.text('color', 7, 7);
  const icon = check.optionalText('icon', 50);
  const unit = check.optionalText('unit', 20);
  if (typeof body.color === 'string' && !/^#[0-9A-Fa-f]{6}$/.test(color)) check.rule('color', 'must look like #1f77b4');
  if (minValue >= maxValue) check.rule('minValue', 'must be smaller than maxValue');
  check.check();
  return [name, minValue, maxValue, color, icon, unit];
}

function seriesId(raw: string | undefined): number {
  const id = parseId(raw ?? '');
  if (id === null) throw notFound('Series not found');
  return id;
}

export const seriesRoutes: Route[] = [
  {
    method: 'GET',
    path: /^\/api\/series$/,
    async handler() {
      const { rows } = await pool.query(`SELECT ${COLUMNS} FROM series ORDER BY id`);
      return { status: 200, body: rows };
    },
  },
  {
    method: 'POST',
    path: /^\/api\/series$/,
    async handler({ request, json }) {
      await requireAdmin(request);
      const { rows } = await pool.query(
        `INSERT INTO series (name, min_value, max_value, color, icon, unit)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
        seriesInput(await json()),
      );
      return { status: 201, body: rows[0], headers: { Location: `/api/series/${rows[0].id}` } };
    },
  },
  {
    method: 'GET',
    path: /^\/api\/series\/([^/]+)$/,
    async handler({ params }) {
      const { rows } = await pool.query(`SELECT ${COLUMNS} FROM series WHERE id = $1`, [seriesId(params[0])]);
      if (!rows[0]) throw notFound('Series not found');
      return { status: 200, body: rows[0] };
    },
  },
  {
    method: 'PUT',
    path: /^\/api\/series\/([^/]+)$/,
    async handler({ request, params, json }) {
      await requireAdmin(request);
      const body = await json();
      const id = seriesId(params[0]);
      const values = seriesInput(body);
      const [, minValue, maxValue] = values;
      const updated = await transaction(async (client) => {
        // The lock keeps new results out until the new range is in force.
        const existing = await client.query('SELECT 1 FROM series WHERE id = $1 FOR UPDATE', [id]);
        if (!existing.rowCount) throw notFound('Series not found');
        const outside = await client.query(
          'SELECT 1 FROM measurements WHERE series_id = $1 AND (value < $2 OR value > $3) LIMIT 1',
          [id, minValue, maxValue],
        );
        if (outside.rowCount) throw new HttpError(409, 'The new range excludes results already stored in this series');
        const { rows } = await client.query(
          `UPDATE series SET name = $2, min_value = $3, max_value = $4, color = $5, icon = $6, unit = $7
           WHERE id = $1 RETURNING ${COLUMNS}`,
          [id, ...values],
        );
        return rows[0];
      });
      return { status: 200, body: updated };
    },
  },
  {
    method: 'DELETE',
    path: /^\/api\/series\/([^/]+)$/,
    async handler({ request, params }) {
      await requireAdmin(request);
      // Sensors and results go with it through ON DELETE CASCADE.
      const { rowCount } = await pool.query('DELETE FROM series WHERE id = $1', [seriesId(params[0])]);
      if (!rowCount) throw notFound('Series not found');
      return { status: 204 };
    },
  },
];
