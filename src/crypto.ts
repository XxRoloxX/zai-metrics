import { argon2, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const argon2Async = promisify(argon2);

// Argon2id with the OWASP minimum parameters; memory is in KiB.
const PARAMS = { memory: 19_456, passes: 2, parallelism: 1, tagLength: 32 };

const encode = (data: Buffer) => data.toString('base64').replace(/=+$/, '');

export async function hashPassword(password: string): Promise<string> {
  const nonce = randomBytes(16);
  const hash = await argon2Async('argon2id', { ...PARAMS, message: password, nonce });
  const { memory, passes, parallelism } = PARAMS;
  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${encode(nonce)}$${encode(hash)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const match = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/.exec(stored);
  if (!match) return false;
  const [, memory, passes, parallelism, nonce, hash] = match as unknown as string[];
  const expected = Buffer.from(hash!, 'base64');
  const actual = await argon2Async('argon2id', {
    message: password,
    nonce: Buffer.from(nonce!, 'base64'),
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
    tagLength: expected.length,
  });
  return timingSafeEqual(actual, expected);
}

/** 256 random bits as 43 URL-safe characters; used for sensor keys and session tokens. */
export const randomSecret = () => randomBytes(32).toString('base64url');

// The secrets are high-entropy, so a fast hash is enough and allows lookup by hash.
export const sha256 = (value: string) => createHash('sha256').update(value).digest();
