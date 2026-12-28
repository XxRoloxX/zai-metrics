import express, { type ErrorRequestHandler, type RequestHandler, type Router } from 'express';
import { log } from '../logger.ts';
import { securityHeaders, toHttpError } from './middleware.ts';
import { notFound } from './problem.ts';

const unknownPath: RequestHandler = () => {
  throw notFound();
};

/** Every error leaves here as Problem Details. */
const sendProblem: ErrorRequestHandler = (error, req, res, _next) => {
  const problem = toHttpError(error);
  if (problem.status === 500) {
    // Details stay in the log; the client gets no stack trace or SQL text.
    log.error('request failed', {
      method: req.method,
      path: req.originalUrl,
      error: error instanceof Error ? error.stack : String(error),
    });
  }
  const instance = req.originalUrl.split('?')[0]!;
  res.status(problem.status).set(problem.headers).type('application/problem+json').json(problem.toProblem(instance));
};

export function createApp(routers: Router[]) {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(securityHeaders, ...routers, unknownPath, sendProblem);
  return app;
}
