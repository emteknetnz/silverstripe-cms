import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import {
  Link,
  Outlet,
  RouterProvider,
  createMemoryRouter,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { vi } from 'vitest';
import { ApiRootContext } from '../../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import { ModalHost } from '../../../../../../admin/client/src/containers/AdminShell/ModalHost';
import { UnsavedGuard } from '../../../../../../admin/client/src/containers/AdminShell/UnsavedGuard';
import { QueryHost } from '../../../../../../admin/client/src/containers/AdminShell/form/tests/formHarness';
import { createList } from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { ToastsProvider } from '../../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import type { ApiRoot } from '../../../../../../admin/client/src/contract/types';
import { DirtyRegistryProvider } from '../../../../../../admin/client/src/lib/form/dirty';
import { createPage, Host } from '../../PageScreen/tests/pageScreenHarness';
import {
  answerWith,
  record,
  root,
  stubRoutes,
  type Request,
  type Route,
} from '../../PageTree/tests/pageTreeHarness';

export const P = '/site/admin/api/cms/pages';

export const API_ROOT = readFixture<ApiRoot>('api-root.shell');

type TypeList = { items: { className: string; title: string }[]; total: number };

export const ROOT_TYPES = readFixture<TypeList>('type-list.pages-root');
const pickType = (title: string) => ROOT_TYPES.items.filter((item) => item.title === title);
export const CHILD_TYPES: TypeList = {
  items: [...pickType('Virtual Page'), ...pickType('Page')],
  total: 2,
};
export const NO_TYPES: TypeList = { items: [], total: 0 };

export const typesRequest = (parentId = 0): Request => ({
  method: 'GET',
  path: parentId === 0 ? `${P}/types` : `${P}/${parentId}/types`,
  query: {},
});

export const createRequest = (parentId = 0): Request => ({
  method: 'POST',
  path: parentId === 0 ? P : `${P}/${parentId}/children`,
  query: {},
});

/** Stubs `fetch` with the reads of the add screen; a route given here takes the place of a default */
export const stubAdd = (overrides: Route[] = []) =>
  stubRoutes([
    ...overrides,
    [typesRequest(), answerWith(ROOT_TYPES)],
    [typesRequest(6), answerWith(CHILD_TYPES)],
    [record(6), answerWith(createPage({ id: 6, title: 'Page 6' }))],
    [record(7), answerWith(createPage({ id: 7, title: 'Page 7' }))],
    [root(), answerWith(createList([6, 7]))],
  ]);

// jsdom has no Request, and the data router needs one.
class StubRequest {
  readonly url: string;
  readonly method: string;
  readonly signal: AbortSignal | null | undefined;
  readonly headers: Headers;

  constructor(input: unknown, init?: RequestInit) {
    this.url = String(input);
    this.method = init?.method ?? 'GET';
    this.signal = init?.signal;
    this.headers = new Headers(init?.headers);
  }
}

// Constants, because lint bans a literal in JSX
const LOCATION = 'Location';
const BACK = 'Back';

const LocationProbe = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output aria-label={LOCATION}>{pathname}</output>
      <button type="button" onClick={() => void navigate(-1)}>
        {BACK}
      </button>
    </>
  );
};

export const readLocation = () => screen.getByRole('status', { name: LOCATION }).textContent;

type RenderOptions = {
  apiRoot?: ApiRoot;
  extra?: ReactNode;
  /** Plain router links outside the section, to change the URL from outside */
  links?: string[];
};

/** The section under the shell's contexts and guard, with `/site-pages` behind the address */
export const renderAdd = (
  path: string,
  { apiRoot = API_ROOT, extra, links = [] }: RenderOptions = {},
) => {
  vi.stubGlobal('Request', StubRequest);
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <DirtyRegistryProvider>
            <UnsavedGuard />
            <Outlet />
            <LocationProbe />
            {links.map((to) => (
              <Link key={to} to={to}>
                {to}
              </Link>
            ))}
            <ModalHost />
            {extra}
          </DirtyRegistryProvider>
        ),
        children: [{ path: 'site-pages/*', element: <Host /> }],
      },
    ],
    {
      basename: '/site/admin',
      initialEntries:
        path === ''
          ? ['/site/admin/site-pages']
          : ['/site/admin/site-pages', `/site/admin/site-pages/${path}`],
      future: {
        v7_relativeSplatPath: true,
        v7_fetcherPersist: true,
        v7_normalizeFormMethod: true,
        v7_partialHydration: true,
        v7_skipActionErrorRevalidation: true,
      },
    },
  );
  render(
    <ApiRootContext.Provider value={apiRoot}>
      <QueryHost>
        <ToastsProvider>
          <RouterProvider router={router} future={{ v7_startTransition: true }} />
        </ToastsProvider>
      </QueryHost>
    </ApiRootContext.Provider>,
  );
};

export const getLocationGroup = () =>
  screen.getByRole('group', { name: 'Choose where to create this page' });

export const getPlace = (name: 'Top level' | 'Under another page') =>
  within(getLocationGroup()).getByRole<HTMLInputElement>('radio', { name });

export const getTypeGroup = () => screen.getByRole('group', { name: 'Choose page type' });

export const findType = (name: string) => screen.findByRole<HTMLInputElement>('radio', { name });

export const getType = (name: string) =>
  within(getTypeGroup()).getByRole<HTMLInputElement>('radio', { name });

/** The position of each named radio among the types, so names and order are both checked */
export const readTypePositions = (names: string[]) => {
  const radios = within(getTypeGroup()).getAllByRole('radio');
  return { count: radios.length, positions: names.map((name) => radios.indexOf(getType(name))) };
};

export const getName = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Page name' });

export const queryCreate = () => screen.queryByRole('button', { name: 'Create' });

export const findCreate = () => screen.findByRole('button', { name: 'Create' });

export const openPicker = () =>
  userEvent.click(screen.getByRole('button', { name: 'Choose: Parent page' }));

/** Chooses a page in the open or closed "Under another page" picker */
export const choosePage = async (title: string) => {
  await userEvent.click(getPlace('Under another page'));
  await openPicker();
  const tree = await screen.findByRole('tree', { name: 'Parent page' });
  await userEvent.click(await within(tree).findByRole('treeitem', { name: title }));
};

export const readAlerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent);

export const NONE_ALLOWED = 'No page can be added here.';
export const ROOT_NAMES = ['Page', 'Error Page', 'Redirector Page', 'Virtual Page'];
export const CHILD_NAMES = ['Virtual Page', 'Page'];

export const refusal = (...errors: { value: string; code: string; field?: string }[]) => ({
  status: 'error',
  errors: errors.map((error) => ({ type: 'error', ...error })),
});
