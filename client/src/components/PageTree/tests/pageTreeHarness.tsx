import { screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { renderWithQueryClient } from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import { json, urlOf } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { configureApi } from '../../../../../../admin/client/src/lib/api/api';

const LIST = '/site/admin/api/cms/pages';
export const SECTION_PATH = '/site/admin/site-pages/';

export type Request = {
  method: string;
  path: string;
  query: Record<string, string>;
  /** The parsed JSON body, only for a request that has one */
  body?: unknown;
};

type Ancestor = { ID: number; Title: string };

export const record = (id: number): Request => ({
  method: 'GET',
  path: `${LIST}/${id}`,
  query: {},
});

export const root = (extra: Record<string, string> = {}): Request => ({
  method: 'GET',
  path: LIST,
  query: { 'filter[ParentID]': '0', limit: '100', ...extra },
});

export const children = (id: number, extra: Record<string, string> = {}): Request => ({
  method: 'GET',
  path: `${LIST}/${id}/children`,
  query: { limit: '100', ...extra },
});

export const move = (id: number): Request => ({
  method: 'POST',
  path: `${LIST}/${id}:move`,
  query: {},
});

export const createPageRecord = (id: number, ancestors: Ancestor[] = []) => {
  const recorded = readFixture<{ ID: number; meta: Record<string, unknown> }>('record.pages-deep');
  return { ...recorded, ID: id, meta: { ...recorded.meta, ancestors } };
};

const toKey = ({ method, path, query }: Request): string =>
  JSON.stringify([method, path, Object.entries(query).sort(([a], [b]) => a.localeCompare(b))]);

export type Route = [Request, () => Response | Promise<Response>];

export const answerWith =
  (body: unknown, status = 200) =>
  () =>
    json(status, body);

/** Stubs `fetch` to answer only the given requests, and returns the requests it got, in order */
export const stubRoutes = (routes: Route[]): Request[] => {
  const requests: Request[] = [];
  configureApi({ apiUrl: '/site/admin/api', csrfToken: 'token', baseUrl: '/site/' });
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(urlOf(input), 'http://x');
      const request = {
        method: init?.method ?? 'GET',
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        ...(typeof init?.body === 'string' ? { body: JSON.parse(init.body) as unknown } : {}),
      };
      requests.push(request);
      const route = routes.find(([expected]) => toKey(expected) === toKey(request));
      if (route === undefined) {
        throw new Error(`Unexpected request ${request.method} ${url.pathname}${url.search}`);
      }
      return route[1]();
    }),
  );
  return requests;
};

export const renderInRouter = (ui: ReactElement, path = '/site/admin/site-pages') =>
  renderWithQueryClient(
    <MemoryRouter
      basename="/site/admin"
      initialEntries={[path]}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      {ui}
    </MemoryRouter>,
  );

export const getTree = () => screen.getByRole('tree', { name: 'Page tree' });

export const readCurrentItems = () =>
  within(getTree())
    .queryAllByRole('treeitem')
    .filter((item) => item.hasAttribute('aria-current'));
