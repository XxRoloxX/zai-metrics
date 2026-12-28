import type { RequestHandler } from 'express';
import type { SeriesInput } from '../domain.ts';
import { HttpError, notFound } from '../http/problem.ts';
import { createRouter } from '../http/router.ts';
import { pathId, Validator } from '../http/validation.ts';
import { jsonBody } from '../middleware/body.ts';
import { allow } from '../middleware/negotiate.ts';
import type { SeriesRepository } from '../repositories/types.ts';

function parseSeries(body: Record<string, unknown>): SeriesInput {
  const check = new Validator(body);
  const name = check.text('name', 1, 100);
  const minValue = check.number('minValue');
  const maxValue = check.number('maxValue');
  const color = check.text('color', 7, 7);
  const icon = check.optionalText('icon', 50);
  const unit = check.optionalText('unit', 20);
  if (typeof body.color === 'string' && !/^#[0-9A-Fa-f]{6}$/.test(color)) check.rule('color', 'must look like #1f77b4');
  if (minValue >= maxValue) check.rule('minValue', 'must be smaller than maxValue');
  check.check();
  return { name, minValue, maxValue, color, icon, unit };
}

const unknownSeries = () => notFound('Series not found');

export function seriesRoutes(series: SeriesRepository, requireAdmin: RequestHandler) {
  const router = createRouter();

  router
    .route('/')
    .all(allow('GET', 'POST'))
    .get(async (_req, res) => {
      res.json(await series.list());
    })
    .post(requireAdmin, ...jsonBody, async (req, res) => {
      const created = await series.create(parseSeries(req.body));
      res.status(201).location(`/api/series/${created.id}`).json(created);
    });

  router
    .route('/:id')
    .all(allow('GET', 'PUT', 'DELETE'))
    .get(async (req, res) => {
      const found = await series.find(pathId(req.params.id, 'Series'));
      if (!found) throw unknownSeries();
      res.json(found);
    })
    .put(requireAdmin, ...jsonBody, async (req, res) => {
      const id = pathId(req.params.id, 'Series');
      const result = await series.update(id, parseSeries(req.body));
      if (result === 'missing') throw unknownSeries();
      if (result === 'excludes-results') {
        throw new HttpError(409, 'The new range excludes results already stored in this series');
      }
      res.json(result);
    })
    .delete(requireAdmin, async (req, res) => {
      if (!(await series.remove(pathId(req.params.id, 'Series')))) throw unknownSeries();
      res.status(204).end();
    });

  return router;
}
