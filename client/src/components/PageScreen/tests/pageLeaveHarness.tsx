import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { Outlet, RouterProvider, createMemoryRouter } from 'react-router-dom';
import { expect, vi } from 'vitest';
import { ApiRootContext } from '../../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import { ModalHost } from '../../../../../../admin/client/src/containers/AdminShell/ModalHost';
import { UnsavedGuard } from '../../../../../../admin/client/src/containers/AdminShell/UnsavedGuard';
import { QueryHost } from '../../../../../../admin/client/src/containers/AdminShell/form/tests/formHarness';
import ToastsContainer, {
  ToastsProvider,
} from '../../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import { DirtyRegistryProvider } from '../../../../../../admin/client/src/lib/form/dirty';
import { API_ROOT, findPageName, Host, readHeadings } from './pageScreenHarness';
import type { Server, View } from './pageActionsHarness';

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

type RoutedOptions = {
  extra?: ReactNode;
  /** Every toast has the role `alert`, so a test that reads that role leaves the toasts out */
  hasToasts?: boolean;
};

/** The page screen under a data router, with the unsaved-changes guard that the shell gives it */
export const renderRouted = async (
  view: View = 'edit',
  { extra, hasToasts = true }: RoutedOptions = {},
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
            {hasToasts && <ToastsContainer />}
            <ModalHost />
            {extra}
          </DirtyRegistryProvider>
        ),
        children: [{ path: 'site-pages/*', element: <Host /> }],
      },
    ],
    {
      basename: '/site/admin',
      initialEntries: [`/site/admin/site-pages/${view}/15`],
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
    <ApiRootContext.Provider value={API_ROOT}>
      <QueryHost>
        <ToastsProvider>
          <RouterProvider router={router} future={{ v7_startTransition: true }} />
        </ToastsProvider>
      </QueryHost>
    </ApiRootContext.Provider>,
  );
  if (view === 'edit') {
    await findPageName();
  } else {
    await screen.findByRole('checkbox', { name: 'Show in menus?' });
  }
};

/** Sets `meta.hasChildren` of both forms, because the recorded states do not agree on it */
export const setHasChildren = (server: Server, hasChildren: boolean) => {
  server.content.meta.hasChildren = hasChildren;
  server.settings.meta.hasChildren = hasChildren;
};

export const clickSectionCrumb = () =>
  userEvent.click(
    within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', {
      name: 'Site pages',
    }),
  );

const GUARD_TEXT = 'You have unsaved changes. Leave this page?';

export const expectGuardDialog = async () => {
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText(GUARD_TEXT)).toBeTruthy();
  expect(within(dialog).getByRole('button', { name: 'Leave' })).toBeTruthy();
  expect(within(dialog).getByRole('button', { name: 'Stay' })).toBeTruthy();
};

export const queryGuardText = () => screen.queryByText(GUARD_TEXT);

export const expectLeftForSection = async () => {
  expect(await screen.findByText('Choose a page in the tree to edit it.')).toBeTruthy();
  expect(readHeadings()).toEqual(['Site pages']);
};
