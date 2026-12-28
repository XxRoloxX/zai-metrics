// The things the application works with, independent of HTTP and of the database.

export interface Series {
  id: number;
  name: string;
  minValue: number;
  maxValue: number;
  color: string;
  icon: string | null;
  unit: string | null;
}

export type SeriesInput = Omit<Series, 'id'>;

export interface Sensor {
  id: number;
  name: string;
  seriesId: number;
  createdAt: Date;
  lastMeasurementAt: Date | null;
}

/** What a valid API key says about its sender. */
export type SensorIdentity = Pick<Sensor, 'id' | 'seriesId'>;
