// What the routes need from storage. The adapters are in ./postgres.
import type { Measurement, Range, Sensor, SensorIdentity, Series, SeriesInput } from '../domain.ts';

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

export interface MeasurementFilter {
  /** All series when undefined; none when empty. */
  seriesIds: number[] | undefined;
  from: Date | undefined;
  to: Date | undefined;
  newestFirst: boolean;
  limit: number;
}

export interface MeasurementRepository {
  list(filter: MeasurementFilter): Promise<Measurement[]>;
  find(id: number): Promise<Measurement | null>;
  /**
   * Stores a result unless the series range excludes it, and records when the sensor last sent one.
   * `sensor-gone` when the sensor or its series was removed in the meantime.
   */
  add(
    sensor: SensorIdentity,
    value: number,
    measuredAt: Date,
  ): Promise<Measurement | 'sensor-gone' | { outOfRange: Range }>;
}

export interface UserRepository {
  isEmpty(): Promise<boolean>;
  /** Does nothing when the name is already taken. */
  create(username: string, passwordHash: string): Promise<void>;
  findByUsername(username: string): Promise<{ id: number; passwordHash: string } | null>;
  passwordHash(id: number): Promise<string>;
  /** Also ends every session of the user except the one given. */
  changePassword(id: number, passwordHash: string, keepSession: Buffer): Promise<void>;
}

export interface SessionRepository {
  /** Also clears out expired sessions. */
  create(tokenHash: Buffer, userId: number, ttlSeconds: number): Promise<void>;
  /** Null when the session does not exist or has expired. */
  findUserId(tokenHash: Buffer): Promise<number | null>;
  remove(tokenHash: Buffer): Promise<void>;
}
