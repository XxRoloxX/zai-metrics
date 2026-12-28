// Creates the sample series (F11). Every result goes through the API with a sensor key.
import { run } from './send.ts';
import { createSignal, type Mode } from './values.ts';

const url = (process.env.API_URL || 'http://localhost:3000').replace(/\/+$/, '');
const username = process.env.ADMIN_USERNAME || 'admin';
const password = process.env.ADMIN_PASSWORD;
if (!password) throw new Error('Set ADMIN_PASSWORD (for example with node --env-file=.env)');

const COUNT = 48;
const INTERVAL_SECONDS = 3600;

const SAMPLES: { name: string; unit: string; minValue: number; maxValue: number; color: string; icon: string; signal: [Mode, number, number] }[] = [
  { name: 'CPU load (laptop)', unit: '%', minValue: 0, maxValue: 100, color: '#1f5f99', icon: 'circle', signal: ['walk', 5, 80] },
  { name: 'Memory use (laptop)', unit: '%', minValue: 0, maxValue: 100, color: '#b34700', icon: 'rect', signal: ['walk', 35, 75] },
  { name: 'Request rate (web server)', unit: 'req/s', minValue: 0, maxValue: 10_000, color: '#006e4f', icon: 'triangle', signal: ['sine', 50, 400] },
  { name: 'Request latency (web server)', unit: 'ms', minValue: 0, maxValue: 5000, color: '#6a3d9a', icon: 'diamond', signal: ['walk', 20, 180] },
  { name: 'CPU temperature (laptop)', unit: '°C', minValue: 0, maxValue: 110, color: '#a3142f', icon: 'star', signal: ['walk', 40, 75] },
];

let token = '';

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

({ accessToken: token } = await api<{ accessToken: string }>('POST', '/api/auth/login', { username, password }));
const existing = await api<{ id: number; name: string }[]>('GET', '/api/series');

for (const { signal: [mode, min, max], ...input } of SAMPLES) {
  const series = existing.find((s) => s.name === input.name) ?? (await api<{ id: number }>('POST', '/api/series', input));
  const stored = await api<unknown[]>('GET', `/api/measurements?series=${series.id}&limit=${COUNT}`);
  if (stored.length >= COUNT) {
    console.log(`${input.name}: already has data, skipped`);
    continue;
  }

  const sensor = await api<{ id: number; apiKey: string }>('POST', '/api/sensors', {
    name: `Sample data: ${input.name}`,
    seriesId: series.id,
  });
  try {
    const summary = await run({
      target: { url, key: sensor.apiKey },
      value: createSignal({ mode, min, max, period: 86_400, noise: 0.15 }),
      count: COUNT,
      interval: INTERVAL_SECONDS,
      historyEnd: new Date(),
      report: () => {},
    });
    console.log(`${input.name}: ${summary.accepted} accepted, ${summary.rejected} rejected, ${summary.failed} failed`);
    if (summary.accepted !== COUNT) process.exitCode = 1;
  } finally {
    // The key is not stored anywhere, so the temporary sensor is deregistered. Its results stay.
    await api('DELETE', `/api/sensors/${sensor.id}`);
  }
}

await api('POST', '/api/auth/logout');
