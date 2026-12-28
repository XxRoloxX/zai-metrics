import type pg from 'pg';
import type { Sensor, SensorIdentity } from '../../domain.ts';
import type { SensorRepository } from '../types.ts';

const COLUMNS =
  'id, name, series_id AS "seriesId", created_at AS "createdAt", last_measurement_at AS "lastMeasurementAt"';

const FOREIGN_KEY_VIOLATION = '23503';

export function postgresSensors(pool: pg.Pool): SensorRepository {
  return {
    async list() {
      const { rows } = await pool.query<Sensor>(`SELECT ${COLUMNS} FROM sensors WHERE revoked_at IS NULL ORDER BY id`);
      return rows;
    },

    async find(id) {
      const { rows } = await pool.query<Sensor>(
        `SELECT ${COLUMNS} FROM sensors WHERE id = $1 AND revoked_at IS NULL`,
        [id],
      );
      return rows[0] ?? null;
    },

    async findByKeyHash(keyHash) {
      const { rows } = await pool.query<SensorIdentity>(
        'SELECT id, series_id AS "seriesId" FROM sensors WHERE key_hash = $1 AND revoked_at IS NULL',
        [keyHash],
      );
      return rows[0] ?? null;
    },

    async create({ name, seriesId, keyHash }) {
      try {
        const { rows } = await pool.query<Sensor>(
          `INSERT INTO sensors (series_id, name, key_hash) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
          [seriesId, name, keyHash],
        );
        return rows[0]!;
      } catch (error) {
        if ((error as { code?: string }).code === FOREIGN_KEY_VIOLATION) return 'unknown-series';
        throw error;
      }
    },

    async revoke(id) {
      const { rowCount } = await pool.query('UPDATE sensors SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [
        id,
      ]);
      return Boolean(rowCount);
    },
  };
}
