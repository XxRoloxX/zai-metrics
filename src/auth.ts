import type { IncomingMessage } from 'node:http';
import { sha256 } from './crypto.ts';
import { unauthorized } from './http/problem.ts';
import type { SessionRepository } from './repositories/types.ts';

export interface Session {
  userId: number;
  tokenHash: Buffer;
}

export type RequireAdmin = (request: IncomingMessage) => Promise<Session>;

/** Guards administrator operations: a valid, unexpired bearer token or 401. */
export function adminGuard(sessions: SessionRepository): RequireAdmin {
  return async (request) => {
    const token = /^Bearer ([A-Za-z0-9_-]+)$/.exec(request.headers.authorization ?? '')?.[1];
    if (!token) throw unauthorized('A bearer token is required');
    const tokenHash = sha256(token);
    const userId = await sessions.findUserId(tokenHash);
    if (userId === null) throw unauthorized('The token is invalid or has expired');
    return { userId, tokenHash };
  };
}
