import { type FieldError, HttpError, notFound } from './problem.ts';

export const MAX_INT4 = 2_147_483_647;

/** Collects every problem of one request: syntax errors give 400, rule violations 422. */
export class Validator {
  #syntax: FieldError[] = [];
  #rules: FieldError[] = [];
  #body: Record<string, unknown>;

  constructor(body: Record<string, unknown>) {
    this.#body = body;
  }

  text(field: string, min: number, max: number): string {
    const value = this.#body[field];
    if (typeof value !== 'string') return this.invalid(field, 'must be a string', '');
    const length = [...value].length;
    if (length < min || length > max) this.rule(field, `must have ${min} to ${max} characters`);
    else if (min > 0 && value.trim() === '') this.rule(field, 'must not be blank');
    if (value.includes('\0')) this.rule(field, 'must not contain a null character');
    return value;
  }

  string(field: string): string {
    const value = this.#body[field];
    return typeof value === 'string' ? value : this.invalid(field, 'must be a string', '');
  }

  optionalText(field: string, max: number): string | null {
    const value = this.#body[field];
    return value === undefined || value === null ? null : this.text(field, 0, max);
  }

  number(field: string): number {
    const value = this.#body[field];
    if (typeof value !== 'number') return this.invalid(field, 'must be a number', Number.NaN);
    // JSON such as 1e999 parses to Infinity.
    if (!Number.isFinite(value)) this.rule(field, 'must be a finite number');
    return value;
  }

  invalid<T>(field: string, message: string, fallback: T): T {
    this.#syntax.push({ field, message });
    return fallback;
  }

  rule(field: string, message: string): void {
    this.#rules.push({ field, message });
  }

  check(): void {
    if (this.#syntax.length) throw new HttpError(400, 'The request is not valid', { errors: this.#syntax });
    if (this.#rules.length) {
      const detail = this.#rules.map((error) => `${error.field} ${error.message}`).join('; ');
      throw new HttpError(422, detail, { errors: this.#rules });
    }
  }
}

const TIMESTAMP = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|([+-])(\d{2}):?(\d{2}))$/i;

/** Strict ISO 8601 with a time zone. Returns null for anything else, including 30 February. */
export function parseTimestamp(input: string): Date | null {
  const match = TIMESTAMP.exec(input);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = '00', fraction = '', zone, sign, zoneHour, zoneMinute] = match;
  const daysInMonth = new Date(Date.UTC(2000 + (Number(year) % 400), Number(month), 0)).getUTCDate();
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > daysInMonth) return null;
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) return null;
  if (sign && (Number(zoneHour) > 23 || Number(zoneMinute) > 59)) return null;
  const offset = sign ? `${sign}${zoneHour}:${zoneMinute}` : zone!.toUpperCase();
  const date = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}${fraction}${offset}`);
  const utcYear = date.getUTCFullYear();
  return utcYear >= 1 && utcYear <= 9999 ? date : null;
}

/** Path identifiers that cannot exist are simply "not found". */
export function parseId(raw: string, max = MAX_INT4): number | null {
  if (!/^\d{1,16}$/.test(raw)) return null;
  const id = Number(raw);
  return id >= 1 && id <= max ? id : null;
}

/** The identifier in a path, or 404 naming the resource. */
export function pathId(raw: string | undefined, resource: string, max = MAX_INT4): number {
  const id = parseId(raw ?? '', max);
  if (id === null) throw notFound(`${resource} not found`);
  return id;
}
