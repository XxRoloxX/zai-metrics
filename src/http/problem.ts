import { STATUS_CODES } from 'node:http';

export interface FieldError {
  field: string;
  message: string;
}

/** An error that is reported to the client as RFC 9457 Problem Details. */
export class HttpError extends Error {
  status: number;
  errors: FieldError[] | undefined;
  headers: Record<string, string>;

  constructor(status: number, detail: string, options: { errors?: FieldError[]; headers?: Record<string, string> } = {}) {
    super(detail);
    this.status = status;
    this.errors = options.errors;
    this.headers = options.headers ?? {};
  }

  toProblem(instance: string) {
    return {
      type: 'about:blank',
      title: STATUS_CODES[this.status] ?? 'Error',
      status: this.status,
      detail: this.message,
      instance,
      ...(this.errors && { errors: this.errors }),
    };
  }
}

export const unauthorized = (detail: string) =>
  new HttpError(401, detail, { headers: { 'WWW-Authenticate': 'Bearer' } });

export const notFound = (detail = 'Resource not found') => new HttpError(404, detail);
