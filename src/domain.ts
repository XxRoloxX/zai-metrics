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
