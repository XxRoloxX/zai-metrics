import { isUtf8 } from 'node:buffer';
import express, { type RequestHandler, Router } from 'express';
import { HttpError } from './problem.ts';

const MAX_BODY_BYTES = 16 * 1024;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=31536000',
  'Cache-Control': 'no-store',
};

/** Paths are exact: `/api/series/` and `/API/series` do not exist. */
export const createRouter = () => Router({ caseSensitive: true, strict: true });

export const securityHeaders: RequestHandler = (_req, res, next) => {
  res.set(SECURITY_HEADERS);
  next();
};

/** First step of every path: 405 for other methods, then 406 when the client will not take JSON. */
export function allow(...methods: string[]): RequestHandler {
  return (req, _res, next) => {
    // Express answers HEAD with the GET handler.
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    if (!methods.includes(method)) {
      throw new HttpError(405, 'Method not allowed', { headers: { Allow: methods.join(', ') } });
    }
    if (!req.accepts('application/json', 'application/problem+json')) {
      throw new HttpError(406, 'Only application/json is available');
    }
    next();
  };
}

const requireJsonType: RequestHandler = (req, _res, next) => {
  const type = req.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') throw new HttpError(415, 'Content-Type must be application/json');
  next();
};

const parseJson = express.json({
  limit: MAX_BODY_BYTES,
  inflate: false,
  // The parser would silently replace invalid bytes.
  verify: (_req, _res, bytes) => {
    if (!isUtf8(bytes)) throw new HttpError(400, 'The body is not valid UTF-8');
  },
});

const requireObject: RequestHandler = (req, _res, next) => {
  if (typeof req.body !== 'object' || req.body === null || Array.isArray(req.body)) {
    throw new HttpError(400, 'The body must be a JSON object');
  }
  next();
};

/** 415, 413 or 400 unless the body is a JSON object, which is then in `req.body`. */
export const jsonBody: RequestHandler[] = [requireJsonType, parseJson, requireObject];

/** Anything thrown becomes a problem; unexpected errors reveal nothing. */
export function toHttpError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  // Errors of Express and its body parser carry a status.
  const { status, type, message } = error as { status?: number; type?: string; message: string };
  if (type === 'entity.too.large') return new HttpError(413, `The body may have at most ${MAX_BODY_BYTES} bytes`);
  if (type === 'entity.parse.failed') return new HttpError(400, 'The body is not valid JSON');
  if (status && status >= 400 && status < 500) return new HttpError(status, message);
  return new HttpError(500, 'Unexpected server error');
}
