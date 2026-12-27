import type { IncomingMessage, ServerResponse } from 'node:http';
import { log } from '../logger.ts';
import { HttpError, notFound } from './problem.ts';

const MAX_BODY_BYTES = 16 * 1024;

export interface Context {
  request: IncomingMessage;
  url: URL;
  params: string[];
  /** Reads the body as a JSON object (415, 413 or 400 when it is not one). */
  json(): Promise<Record<string, unknown>>;
}

export interface Reply {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface Route {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: RegExp;
  handler: (context: Context) => Promise<Reply>;
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=31536000',
  'Cache-Control': 'no-store',
};

function acceptsJson(accept: string | undefined): boolean {
  if (!accept) return true;
  return accept.split(',').some((entry) => {
    const [type = '', ...params] = entry.split(';').map((part) => part.trim().toLowerCase());
    const refused = params.some((param) => /^q=0(\.0*)?$/.test(param));
    return !refused && ['*/*', 'application/*', 'application/json', 'application/problem+json'].includes(type);
  });
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const type = request.headers['content-type']?.split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') throw new HttpError(415, 'Content-Type must be application/json');

  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    // The rest is still consumed, so that the client receives the response.
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BODY_BYTES) throw new HttpError(413, `The body may have at most ${MAX_BODY_BYTES} bytes`);

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new HttpError(400, 'The body is not valid JSON');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'The body must be a JSON object');
  }
  return body as Record<string, unknown>;
}

function send(response: ServerResponse, reply: Reply, contentType: string) {
  const payload = reply.body === undefined ? undefined : JSON.stringify(reply.body);
  response.writeHead(reply.status, {
    ...SECURITY_HEADERS,
    ...reply.headers,
    ...(payload !== undefined && {
      'Content-Type': `${contentType}; charset=utf-8`,
      'Content-Length': Buffer.byteLength(payload),
    }),
  });
  response.end(payload);
}

async function dispatch(routes: Route[], request: IncomingMessage): Promise<Reply> {
  const url = new URL(`http://localhost${request.url?.startsWith('/') ? request.url : '/'}`);
  const matching = routes.filter((route) => route.path.test(url.pathname));
  if (!matching.length) throw notFound();

  const method = request.method === 'HEAD' ? 'GET' : request.method;
  const route = matching.find((candidate) => candidate.method === method);
  if (!route) {
    const allow = matching.map((candidate) => candidate.method).join(', ');
    throw new HttpError(405, 'Method not allowed', { headers: { Allow: allow } });
  }
  if (!acceptsJson(request.headers.accept)) throw new HttpError(406, 'Only application/json is available');

  const params = route.path.exec(url.pathname)!.slice(1);
  return route.handler({ request, url, params, json: () => readJson(request) });
}

export function handle(routes: Route[]) {
  return async (request: IncomingMessage, response: ServerResponse) => {
    try {
      send(response, await dispatch(routes, request), 'application/json');
    } catch (error) {
      let problem: HttpError;
      if (error instanceof HttpError) {
        problem = error;
      } else {
        // Details stay in the log; the client gets no stack trace or SQL text.
        log.error('request failed', {
          method: request.method,
          path: request.url,
          error: error instanceof Error ? error.stack : String(error),
        });
        problem = new HttpError(500, 'Unexpected server error');
      }
      const instance = request.url?.split('?')[0] ?? '/';
      send(response, { status: problem.status, body: problem.toProblem(instance), headers: problem.headers }, 'application/problem+json');
    }
  };
}
