import type pg from 'pg';
import { transaction } from '../../db.ts';
import type { Series, SeriesInput } from '../../domain.ts';
import type { SeriesRepository } from '../types.ts';

const COLUMNS = 'id, name, min_value AS "minValue", max_value AS "maxValue", color, icon, unit';

const parameters = ({ name, minValue, maxValue, color, icon, unit }: SeriesInput) => [
  name,
  minValue,
  maxValue,
  color,
  icon,
  unit,
];

export function postgresSeries(pool: pg.Pool): SeriesRepository {
  return {
    async list() {
      const { rows } = await pool.query<Series>(`SELECT ${COLUMNS} FROM series ORDER BY id`);
      return rows;
    },

    async find(id) {
      const { rows } = await pool.query<Series>(`SELECT ${COLUMNS} FROM series WHERE id = $1`, [id]);
      return rows[0] ?? null;
    },

    async create(input) {
      const { rows } = await pool.query<Series>(
        `INSERT INTO series (name, min_value, max_value, color, icon, unit)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
        parameters(input),
      );
      return rows[0]!;
    },

    update(id, input) {
      return transaction(pool, async (client) => {
        // The lock keeps new results out until the new range is in force.
        const existing = await client.query('SELECT 1 FROM series WHERE id = $1 FOR UPDATE', [id]);
        if (!existing.rowCount) return 'missing';
        const outside = await client.query(
          'SELECT 1 FROM measurements WHERE series_id = $1 AND (value < $2 OR value > $3) LIMIT 1',
          [id, input.minValue, input.maxValue],
        );
        if (outside.rowCount) return 'excludes-results';
        const { rows } = await client.query<Series>(
          `UPDATE series SET name = $2, min_value = $3, max_value = $4, color = $5, icon = $6, unit = $7
           WHERE id = $1 RETURNING ${COLUMNS}`,
          [id, ...parameters(input)],
        );
        return rows[0]!;
      });
    },

    async remove(id) {
      // Sensors and results go with it through ON DELETE CASCADE.
      const { rowCount } = await pool.query('DELETE FROM series WHERE id = $1', [id]);
      return Boolean(rowCount);
    },
  };
}
