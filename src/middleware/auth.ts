import type { RequestHandler } from 'express';
import { sha256 } from '../crypto.ts';
import type { SensorIdentity } from '../domain.ts';
import { unauthorized } from '../http/problem.ts';
import type { SensorRepository, SessionRepository } from '../repositories/types.ts';

export interface Session {
  userId: number;
  tokenHash: Buffer;
}

declare global {
  namespace Express {
    // Set by the middleware below for the handlers that follow it.
    interface Locals {
      session?: Session;
      sensor?: SensorIdentity;
    }
  }
}

/**
 * Records who is calling when the request carries a valid, unexpired bearer token.
 * It never rejects: public paths ignore the token, and `adminOnly` refuses the others.
 */
export function authenticate(sessions: SessionRepository): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer ([A-Za-z0-9_-]+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (token) {
      const tokenHash = sha256(token);
      const userId = await sessions.findUserId(tokenHash);
      if (userId !== null) res.locals.session = { userId, tokenHash };
    }
    next();
  };
}

/** Administrator operations: 401 unless `authenticate` found a session. */
export const adminOnly: RequestHandler = (_req, res, next) => {
  if (!res.locals.session) throw unauthorized('A valid bearer token is required');
  next();
};

export const badKey = () => unauthorized('A valid sensor API key is required in the X-API-Key header');

/** Sending results: the API key of a registered sensor or 401. */
export function sensorGuard(sensors: SensorRepository): RequestHandler {
  return async (req, res, next) => {
    const key = req.headers['x-api-key'];
    if (typeof key !== 'string' || !key) throw badKey();
    const sensor = await sensors.findByKeyHash(sha256(key));
    if (!sensor) throw badKey();
    res.locals.sensor = sensor;
    next();
  };
}
