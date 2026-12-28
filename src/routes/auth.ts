import type { RequireAdmin } from '../auth.ts';
import { config } from '../config.ts';
import { hashPassword, randomSecret, sha256, verifyPassword } from '../crypto.ts';
import { HttpError, unauthorized } from '../http/problem.ts';
import type { Route } from '../http/router.ts';
import { Validator } from '../http/validation.ts';
import { log } from '../logger.ts';
import type { SessionRepository, UserRepository } from '../repositories/types.ts';

const MAX_PASSWORD = 200;

// Verified when the user does not exist, so both failures take the same time.
const dummyHash = await hashPassword(randomSecret());

function parseLogin(body: Record<string, unknown>) {
  const check = new Validator(body);
  const username = check.string('username');
  const password = check.string('password');
  check.check();
  return { username, password };
}

function parsePasswordChange(body: Record<string, unknown>) {
  const check = new Validator(body);
  const currentPassword = check.string('currentPassword');
  const newPassword = check.string('newPassword');
  if (newPassword.length < 8 || newPassword.length > MAX_PASSWORD) {
    check.rule('newPassword', `must have 8 to ${MAX_PASSWORD} characters`);
  }
  check.check();
  return { currentPassword, newPassword };
}

export function authRoutes(users: UserRepository, sessions: SessionRepository, requireAdmin: RequireAdmin): Route[] {
  return [
    {
      method: 'POST',
      path: /^\/api\/auth\/login$/,
      async handler({ json }) {
        const { username, password } = parseLogin(await json());

        // Input that cannot match still costs one verification.
        const usable = !username.includes('\0') && password.length <= MAX_PASSWORD;
        const user = usable ? await users.findByUsername(username) : null;
        const valid = await verifyPassword(usable ? password : '', user?.passwordHash ?? dummyHash);
        if (!user || !valid) {
          log.warn('failed login');
          throw unauthorized('Wrong username or password');
        }

        const accessToken = randomSecret();
        await sessions.create(sha256(accessToken), user.id, config.tokenTtlSeconds);
        return { status: 200, body: { accessToken, tokenType: 'Bearer', expiresIn: config.tokenTtlSeconds } };
      },
    },
    {
      method: 'POST',
      path: /^\/api\/auth\/logout$/,
      async handler({ request }) {
        const session = await requireAdmin(request);
        await sessions.remove(session.tokenHash);
        return { status: 204 };
      },
    },
    {
      method: 'PUT',
      path: /^\/api\/auth\/password$/,
      async handler({ request, json }) {
        const session = await requireAdmin(request);
        const { currentPassword, newPassword } = parsePasswordChange(await json());

        const stored = await users.passwordHash(session.userId);
        if (currentPassword.length > MAX_PASSWORD || !(await verifyPassword(currentPassword, stored))) {
          throw new HttpError(403, 'The current password is wrong');
        }
        await users.changePassword(session.userId, await hashPassword(newPassword), session.tokenHash);
        return { status: 204 };
      },
    },
  ];
}
