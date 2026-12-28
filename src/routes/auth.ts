import type { RequestHandler } from 'express';
import { config } from '../config.ts';
import { hashPassword, randomSecret, sha256, verifyPassword } from '../crypto.ts';
import { HttpError, unauthorized } from '../http/problem.ts';
import { createRouter } from '../http/router.ts';
import { Validator } from '../http/validation.ts';
import { log } from '../logger.ts';
import { jsonBody } from '../middleware/body.ts';
import { allow } from '../middleware/negotiate.ts';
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

export function authRoutes(users: UserRepository, sessions: SessionRepository, requireAdmin: RequestHandler) {
  const router = createRouter();

  router
    .route('/login')
    .all(allow('POST'))
    .post(...jsonBody, async (req, res) => {
      const { username, password } = parseLogin(req.body);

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
      res.json({ accessToken, tokenType: 'Bearer', expiresIn: config.tokenTtlSeconds });
    });

  router
    .route('/logout')
    .all(allow('POST'))
    .post(requireAdmin, async (_req, res) => {
      await sessions.remove(res.locals.session!.tokenHash);
      res.status(204).end();
    });

  router
    .route('/password')
    .all(allow('PUT'))
    .put(requireAdmin, ...jsonBody, async (req, res) => {
      const { userId, tokenHash } = res.locals.session!;
      const { currentPassword, newPassword } = parsePasswordChange(req.body);

      const stored = await users.passwordHash(userId);
      if (currentPassword.length > MAX_PASSWORD || !(await verifyPassword(currentPassword, stored))) {
        throw new HttpError(403, 'The current password is wrong');
      }
      await users.changePassword(userId, await hashPassword(newPassword), tokenHash);
      res.status(204).end();
    });

  return router;
}
