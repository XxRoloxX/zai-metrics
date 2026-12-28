import type { RequestHandler } from 'express';
import { HttpError } from '../http/problem.ts';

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
