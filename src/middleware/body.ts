import { isUtf8 } from 'node:buffer';
import express, { type RequestHandler } from 'express';
import { HttpError } from '../http/problem.ts';

export const MAX_BODY_BYTES = 16 * 1024;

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
