// What the routes need from storage. The adapters are in ./postgres.
import type { Sensor, SensorIdentity, Series, SeriesInput } from '../domain.ts';

export interface SeriesRepository {
  list(): Promise<Series[]>;
  find(id: number): Promise<Series | null>;
  create(input: SeriesInput): Promise<Series>;
  /** `excludes-results` when stored results would fall outside the new range. */
  update(id: number, input: SeriesInput): Promise<Series | 'missing' | 'excludes-results'>;
  /** Removes the series with its sensors and results. False when there is no such series. */
  remove(id: number): Promise<boolean>;
}

/** Deregistered sensors are invisible to every method. */
export interface SensorRepository {
  list(): Promise<Sensor[]>;
  find(id: number): Promise<Sensor | null>;
  findByKeyHash(keyHash: Buffer): Promise<SensorIdentity | null>;
  create(sensor: { name: string; seriesId: number; keyHash: Buffer }): Promise<Sensor | 'unknown-series'>;
  /** False when there is no such sensor. Its results stay. */
  revoke(id: number): Promise<boolean>;
}
