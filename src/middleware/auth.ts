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
    // Set by the guards below for the handlers that follow them.
    interface Locals {
      session?: Session;
      sensor?: SensorIdentity;
    }
  }
}

/** Administrator operations: a valid, unexpired bearer token or 401. */
export function adminGuard(sessions: SessionRepository): RequestHandler {
  return async (req, res, next) => {
    const token = /^Bearer ([A-Za-z0-9_-]+)$/.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw unauthorized('A bearer token is required');
    const tokenHash = sha256(token);
    const userId = await sessions.findUserId(tokenHash);
    if (userId === null) throw unauthorized('The token is invalid or has expired');
    res.locals.session = { userId, tokenHash };
    next();
  };
}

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
