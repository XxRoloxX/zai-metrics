import type { ErrorRequestHandler, RequestHandler } from 'express';
import { HttpError, notFound } from '../http/problem.ts';
import { log } from '../logger.ts';
import { MAX_BODY_BYTES } from './body.ts';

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

export const unknownPath: RequestHandler = () => {
  throw notFound();
};

/** Every error leaves here as Problem Details. */
export const sendProblem: ErrorRequestHandler = (error, req, res, _next) => {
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
