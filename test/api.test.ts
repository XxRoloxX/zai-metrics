// Checks what the course's test script does not. Needs a running API (npm test reads .env).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, describe, it } from 'node:test';
import { parseTimestamp } from '../src/http/validation.ts';
import { run } from '../generator/send.ts';
import { createSignal } from '../generator/values.ts';

const url = process.env.API_URL || 'http://localhost:3000';
const username = process.env.ADMIN_USERNAME || 'admin';
const password = process.env.ADMIN_PASSWORD!;

async function api(method: string, path: string, { body, token, key, raw }: { body?: unknown; token?: string; key?: string; raw?: string } = {}) {
  const payload = raw ?? (body === undefined ? undefined : JSON.stringify(body));
  const response = await fetch(url + path, {
    method,
    headers: {
      ...(payload !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(key && { 'X-API-Key': key }),
    },
    body: payload,
  });
  const text = await response.text();
  return { status: response.status, headers: response.headers, json: text ? JSON.parse(text) : undefined };
}

const login = (pass: string) => api('POST', '/api/auth/login', { body: { username, password: pass } });

describe('timestamps', () => {
  it('accepts ISO 8601 with a time zone', () => {
    assert.equal(parseTimestamp('2026-10-15T08:30:00Z')?.toISOString(), '2026-10-15T08:30:00.000Z');
    assert.equal(parseTimestamp('2026-10-15T10:30:00.5+02:00')?.toISOString(), '2026-10-15T08:30:00.500Z');
  });
  it('rejects missing zones and impossible dates', () => {
    for (const bad of ['2026-10-15', '2026-10-15T08:30:00', '2026-02-30T00:00:00Z', '2026-13-01T00:00:00Z', 'yesterday']) {
      assert.equal(parseTimestamp(bad), null, bad);
    }
  });
});

describe('generator command line', () => {
  it('accepts negative bounds written after a space', () => {
    const args = ['generator/generate.ts', '--key', 'wrong', '--count', '1', '--min', '-5', '--max', '-1'];
    const result = spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, API_URL: url } });
    assert.match(result.stderr, /API key was refused/);
    assert.equal(result.status, 1);
  });
});

describe('generated values', () => {
  it('stay within the requested range', () => {
    for (const mode of ['random', 'sine', 'walk'] as const) {
      const value = createSignal({ mode, min: -2, max: 3, period: 60, noise: 1 });
      for (let i = 0; i < 500; i++) {
        const result = value(new Date(i * 1000));
        assert.ok(result >= -2 && result <= 3, `${mode}: ${result}`);
      }
    }
  });
});

describe('API', () => {
  let token = '';
  let seriesId = 0;
  let sensorId = 0;
  let key = '';

  before(async () => {
    token = (await login(password)).json.accessToken;
    seriesId = (await api('POST', '/api/series', { token, body: { name: 'ZAI-TEST-own', minValue: 0, maxValue: 10, color: '#123456' } })).json.id;
    const sensor = (await api('POST', '/api/sensors', { token, body: { name: 'own', seriesId } })).json;
    ({ id: sensorId, apiKey: key } = sensor);
  });

  after(async () => {
    await api('DELETE', `/api/series/${seriesId}`, { token });
    await api('POST', '/api/auth/logout', { token });
  });

  it('keeps two results with the same timestamp', async () => {
    const body = { value: 1, timestamp: '2026-03-01T00:00:00Z' };
    const first = await api('POST', '/api/measurements', { key, body });
    const second = await api('POST', '/api/measurements', { key, body });
    assert.notEqual(first.json.id, second.json.id);
    assert.equal((await api('GET', `/api/measurements?series=${seriesId}`)).json.length, 2);
  });

  it('answers 400 to bad query parameters and huge identifiers with no results', async () => {
    for (const query of ['limit=0', 'limit=10001', 'sort=value', 'series=a', 'series=', 'to=2026-01-01']) {
      assert.equal((await api('GET', `/api/measurements?${query}`)).status, 400, query);
    }
    assert.deepEqual((await api('GET', '/api/measurements?series=99999999999')).json, []);
    assert.equal((await api('GET', '/api/series/99999999999')).status, 404);
  });

  it('rejects oversized bodies and non-finite numbers', async () => {
    assert.equal((await api('POST', '/api/measurements', { key, raw: `{"value":1,"x":"${'a'.repeat(20_000)}"}` })).status, 413);
    assert.equal((await api('POST', '/api/measurements', { key, raw: '{"value":1e999}' })).status, 422);
    assert.equal((await api('POST', '/api/measurements', { key, raw: '[1]' })).status, 400);
  });

  it('names the allowed methods on 405', async () => {
    const response = await api('DELETE', '/api/measurements/1', { token });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('allow'), 'GET');
  });

  it('refuses every administrator operation without a token', async () => {
    const operations = [
      ['POST', '/api/auth/logout'],
      ['PUT', '/api/auth/password'],
      ['POST', '/api/series'],
      ['PUT', `/api/series/${seriesId}`],
      ['DELETE', `/api/series/${seriesId}`],
      ['GET', '/api/sensors'],
      ['POST', '/api/sensors'],
      ['GET', `/api/sensors/${sensorId}`],
      ['DELETE', `/api/sensors/${sensorId}`],
    ] as const;
    for (const [method, path] of operations) {
      const response = await api(method, path);
      assert.equal(response.status, 401, `${method} ${path}`);
      assert.equal(response.headers.get('www-authenticate'), 'Bearer');
    }
  });

  it('ignores a bad token on public paths and refuses it on administrator ones', async () => {
    assert.equal((await api('GET', '/api/series', { token: 'bogus' })).status, 200);
    assert.equal((await api('GET', '/api/sensors', { token: 'bogus' })).status, 401);
  });

  it('checks the path, then the method, then Accept, then the token, then the body', async () => {
    const status = async (method: string, path: string, headers: Record<string, string> = {}, body?: string) =>
      (await fetch(url + path, { method, headers, body })).status;
    const xml = { Accept: 'application/xml' };
    assert.equal(await status('GET', '/api/nothing', xml), 404);
    // Express treats a mount point with and without the slash alike, but nothing below it.
    assert.equal(await status('GET', '/api/series/'), 200);
    assert.equal(await status('GET', `/api/series/${seriesId}/`), 404);
    assert.equal(await status('GET', '/API/series'), 404);
    assert.equal(await status('DELETE', '/api/series', xml), 405);
    assert.equal(await status('POST', '/api/series', xml), 406);
    assert.equal(await status('POST', '/api/series', { 'Content-Type': 'text/plain' }, 'x'), 401);
    assert.equal(await status('HEAD', '/api/series'), 200);
  });

  it('answers with security headers and nothing that names the server', async () => {
    for (const path of ['/api/series', '/api/nothing']) {
      const { headers } = await fetch(url + path);
      assert.equal(headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'");
      assert.equal(headers.get('x-content-type-options'), 'nosniff');
      assert.equal(headers.get('cache-control'), 'no-store');
      assert.equal(headers.get('x-powered-by'), null);
      assert.equal(headers.get('etag'), null);
    }
  });

  it('answers 400 to an empty body and to bytes that are not UTF-8', async () => {
    const headers = { 'Content-Type': 'application/json', 'X-API-Key': key };
    for (const body of ['', Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d])]) {
      const response = await fetch(`${url}/api/measurements`, { method: 'POST', headers, body });
      assert.equal(response.status, 400);
      assert.match(response.headers.get('content-type')!, /^application\/problem\+json/);
    }
  });

  it('shows a clear message when the generator is rejected', async () => {
    const lines: string[] = [];
    const summary = await run({ target: { url, key }, value: () => 11, count: 1, interval: 1, report: (line) => lines.push(line) });
    assert.equal(summary.rejected, 1);
    assert.match(lines[0]!, /REJECTED.*11.*outside the allowed range \[0, 10\]/);
  });

  it('does not count a rejected result as the sensor\'s last one', async () => {
    const lastSeen = async () => (await api('GET', `/api/sensors/${sensorId}`, { token })).json.lastMeasurementAt;
    const before = await lastSeen();
    assert.equal((await api('POST', '/api/measurements', { key, body: { value: 11 } })).status, 422);
    assert.equal(await lastSeen(), before);
  });

  it('hides a deregistered sensor and refuses its key', async () => {
    assert.equal((await api('DELETE', `/api/sensors/${sensorId}`, { token })).status, 204);
    assert.equal((await api('GET', `/api/sensors/${sensorId}`, { token })).status, 404);
    assert.equal((await api('DELETE', `/api/sensors/${sensorId}`, { token })).status, 404);
    assert.ok(!(await api('GET', '/api/sensors', { token })).json.some((s: { id: number }) => s.id === sensorId));
    assert.equal((await api('POST', '/api/measurements', { key, body: { value: 1 } })).status, 401);
  });

  it('changes the password and ends the other sessions', async () => {
    const other = (await login(password)).json.accessToken;
    const temporary = `${password}-temporary`;
    const change = (from: string, to: string) =>
      api('PUT', '/api/auth/password', { token, body: { currentPassword: from, newPassword: to } });
    assert.equal((await change(password, 'short')).status, 422);
    assert.equal((await change(password, temporary)).status, 204);
    try {
      assert.equal((await login(password)).status, 401);
      assert.equal((await login(temporary)).status, 200);
      assert.equal((await api('GET', '/api/sensors', { token: other })).status, 401);
      assert.equal((await api('GET', '/api/sensors', { token })).status, 200);
    } finally {
      assert.equal((await change(temporary, password)).status, 204);
    }
  });
});
