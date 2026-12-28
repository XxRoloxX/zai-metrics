import type { RequestHandler } from 'express';
import { randomSecret, sha256 } from '../crypto.ts';
import { HttpError, notFound } from '../http/problem.ts';
import { createRouter } from '../http/router.ts';
import { parseId, pathId, Validator } from '../http/validation.ts';
import { jsonBody } from '../middleware/body.ts';
import { allow } from '../middleware/negotiate.ts';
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

export function sensorRoutes(sensors: SensorRepository, requireAdmin: RequestHandler) {
  const router = createRouter();

  router
    .route('/')
    .all(allow('GET', 'POST'))
    .get(requireAdmin, async (_req, res) => {
      res.json(await sensors.list());
    })
    .post(requireAdmin, ...jsonBody, async (req, res) => {
      const { name, seriesId } = parseSensor(req.body);
      if (seriesId === null) throw unknownSeries();
      const apiKey = randomSecret();
      const created = await sensors.create({ name, seriesId, keyHash: sha256(apiKey) });
      if (created === 'unknown-series') throw unknownSeries();
      // The only response that ever contains the key.
      res.status(201).location(`/api/sensors/${created.id}`).json({ ...created, apiKey });
    });

  router
    .route('/:id')
    .all(allow('GET', 'DELETE'))
    .get(requireAdmin, async (req, res) => {
      const sensor = await sensors.find(pathId(req.params.id, 'Sensor'));
      if (!sensor) throw unknownSensor();
      res.json(sensor);
    })
    .delete(requireAdmin, async (req, res) => {
      if (!(await sensors.revoke(pathId(req.params.id, 'Sensor')))) throw unknownSensor();
      res.status(204).end();
    });

  return router;
}
