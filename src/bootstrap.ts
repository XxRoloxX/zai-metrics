import { config } from './config.ts';
import { hashPassword } from './crypto.ts';
import { log } from './logger.ts';
import type { UserRepository } from './repositories/types.ts';

/** Creates the first administrator. An existing password is never overwritten. */
export async function ensureAdmin(users: UserRepository): Promise<void> {
  if (!(await users.isEmpty())) return;
  const password = config.adminPassword();
  if (password.length < 8) throw new Error('ADMIN_PASSWORD must have at least 8 characters');
  await users.create(config.adminUsername, await hashPassword(password));
  log.info('administrator account created', { username: config.adminUsername });
}
