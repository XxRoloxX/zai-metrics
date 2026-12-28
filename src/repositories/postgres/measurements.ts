import type pg from 'pg';
import { transaction } from '../../db.ts';
import { isInRange, type Measurement, type Range } from '../../domain.ts';
import type { MeasurementRepository } from '../types.ts';

const COLUMNS = 'id, series_id AS "seriesId", sensor_id AS "sensorId", value, measured_at AS "timestamp"';

// bigint arrives from PostgreSQL as a string.
const toMeasurement = (row: Measurement): Measurement => ({ ...row, id: Number(row.id) });

export function postgresMeasurements(pool: pg.Pool): MeasurementRepository {
  return {
    async list({ seriesIds, from, to, newestFirst, limit }) {
      const conditions: string[] = [];
      const values: unknown[] = [];
      const where = (condition: string, value: unknown) => {
        values.push(value);
        conditions.push(condition.replace('?', `$${values.length}`));
      };
      if (seriesIds) where('series_id = ANY(?::int[])', seriesIds);
      if (from) where('measured_at >= ?', from);
      if (to) where('measured_at <= ?', to);

      const filter = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const direction = newestFirst ? 'DESC' : 'ASC';
      const { rows } = await pool.query<Measurement>(
        `SELECT ${COLUMNS} FROM measurements ${filter}
         ORDER BY measured_at ${direction}, id ${direction} LIMIT $${values.length + 1}`,
        [...values, limit],
      );
      return rows.map(toMeasurement);
    },

    async find(id) {
      const { rows } = await pool.query<Measurement>(`SELECT ${COLUMNS} FROM measurements WHERE id = $1`, [id]);
      return rows[0] ? toMeasurement(rows[0]) : null;
    },

    add(sensor, value, measuredAt) {
      return transaction(pool, async (client) => {
        // Lock order: series first, then sensor. It matches deleting a series.
        const series = await client.query<Range>(
          'SELECT min_value AS "minValue", max_value AS "maxValue" FROM series WHERE id = $1 FOR SHARE',
          [sensor.seriesId],
        );
        const active = await client.query('SELECT 1 FROM sensors WHERE id = $1 AND revoked_at IS NULL FOR NO KEY UPDATE', [
          sensor.id,
        ]);
        const range = series.rows[0];
        if (!range || !active.rowCount) return 'sensor-gone';
        if (!isInRange(value, range)) return { outOfRange: range };

        await client.query('UPDATE sensors SET last_measurement_at = now() WHERE id = $1', [sensor.id]);
        const { rows } = await client.query<Measurement>(
          `INSERT INTO measurements (series_id, sensor_id, value, measured_at)
           VALUES ($1, $2, $3, $4) RETURNING ${COLUMNS}`,
          [sensor.seriesId, sensor.id, value, measuredAt],
        );
        return toMeasurement(rows[0]!);
      });
    },
  };
}
