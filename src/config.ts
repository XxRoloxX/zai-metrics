function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

function positiveInt(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer`);
  return value;
}

// Database connection settings come from the standard PG* variables, read by `pg`.
export const config = {
  port: positiveInt('PORT', 3000),
  tokenTtlSeconds: positiveInt('TOKEN_TTL_SECONDS', 3600),
  adminUsername: process.env.ADMIN_USERNAME || 'admin',
  adminPassword: () => required('ADMIN_PASSWORD'),
};
