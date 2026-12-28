import type { RequireAdmin } from '../auth.ts';
import { randomSecret, sha256 } from '../crypto.ts';
import { HttpError, notFound } from '../http/problem.ts';
import type { Route } from '../http/router.ts';
import { parseId, pathId, Validator } from '../http/validation.ts';
import type { SensorRepository } from '../repositories/types.ts';

function parseSensor(body: Record<string, unknown>) {
  const check = new Validator(body);
  const name = check.text('name', 1, 100);
  const raw = body.seriesId;
  const isId = Number.isInteger(raw) || (typeof raw === 'string' && raw !== '');
  if (!isId) check.invalid('seriesId', 'must be an identifier', null);
  check.check();
  return { name, seriesId: parseId(String(raw)) };
}

const unknownSensor = () => notFound('Sensor not found');

const unknownSeries = () =>
  new HttpError(422, 'seriesId does not point to an existing series', {
    errors: [{ field: 'seriesId', message: 'does not exist' }],
  });

export function sensorRoutes(sensors: SensorRepository, requireAdmin: RequireAdmin): Route[] {
  return [
    {
      method: 'GET',
      path: /^\/api\/sensors$/,
      async handler({ request }) {
        await requireAdmin(request);
        return { status: 200, body: await sensors.list() };
      },
    },
    {
      method: 'POST',
      path: /^\/api\/sensors$/,
      async handler({ request, json }) {
        await requireAdmin(request);
        const { name, seriesId } = parseSensor(await json());
        if (seriesId === null) throw unknownSeries();
        const apiKey = randomSecret();
        const created = await sensors.create({ name, seriesId, keyHash: sha256(apiKey) });
        if (created === 'unknown-series') throw unknownSeries();
        // The only response that ever contains the key.
        return { status: 201, body: { ...created, apiKey }, headers: { Location: `/api/sensors/${created.id}` } };
      },
    },
    {
      method: 'GET',
      path: /^\/api\/sensors\/([^/]+)$/,
      async handler({ request, params }) {
        await requireAdmin(request);
        const sensor = await sensors.find(pathId(params[0], 'Sensor'));
        if (!sensor) throw unknownSensor();
        return { status: 200, body: sensor };
      },
    },
    {
      method: 'DELETE',
      path: /^\/api\/sensors\/([^/]+)$/,
      async handler({ request, params }) {
        await requireAdmin(request);
        if (!(await sensors.revoke(pathId(params[0], 'Sensor')))) throw unknownSensor();
        return { status: 204 };
      },
    },
  ];
}
