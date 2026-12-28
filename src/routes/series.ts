import type { RequireAdmin } from '../auth.ts';
import type { SeriesInput } from '../domain.ts';
import { HttpError, notFound } from '../http/problem.ts';
import type { Route } from '../http/router.ts';
import { pathId, Validator } from '../http/validation.ts';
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

export function seriesRoutes(series: SeriesRepository, requireAdmin: RequireAdmin): Route[] {
  return [
    {
      method: 'GET',
      path: /^\/api\/series$/,
      async handler() {
        return { status: 200, body: await series.list() };
      },
    },
    {
      method: 'POST',
      path: /^\/api\/series$/,
      async handler({ request, json }) {
        await requireAdmin(request);
        const created = await series.create(parseSeries(await json()));
        return { status: 201, body: created, headers: { Location: `/api/series/${created.id}` } };
      },
    },
    {
      method: 'GET',
      path: /^\/api\/series\/([^/]+)$/,
      async handler({ params }) {
        const found = await series.find(pathId(params[0], 'Series'));
        if (!found) throw unknownSeries();
        return { status: 200, body: found };
      },
    },
    {
      method: 'PUT',
      path: /^\/api\/series\/([^/]+)$/,
      async handler({ request, params, json }) {
        await requireAdmin(request);
        const body = await json();
        const id = pathId(params[0], 'Series');
        const result = await series.update(id, parseSeries(body));
        if (result === 'missing') throw unknownSeries();
        if (result === 'excludes-results') {
          throw new HttpError(409, 'The new range excludes results already stored in this series');
        }
        return { status: 200, body: result };
      },
    },
    {
      method: 'DELETE',
      path: /^\/api\/series\/([^/]+)$/,
      async handler({ request, params }) {
        await requireAdmin(request);
        if (!(await series.remove(pathId(params[0], 'Series')))) throw unknownSeries();
        return { status: 204 };
      },
    },
  ];
}
