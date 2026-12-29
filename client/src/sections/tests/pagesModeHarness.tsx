import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
  type RenderResult,
} from '@testing-library/react';
import { Outlet, RouterProvider, createBrowserRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, onTestFinished, vi } from 'vitest';
import { ApiRootContext } from '../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import { ModalHost } from '../../../../../admin/client/src/containers/AdminShell/ModalHost';
import { UnsavedGuard } from '../../../../../admin/client/src/containers/AdminShell/UnsavedGuard';
import { QueryHost } from '../../../../../admin/client/src/containers/AdminShell/form/tests/formHarness';
import {
  mockSize,
  restoreProperties,
} from '../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import ToastsContainer, {
  ToastsProvider,
} from '../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import type { ApiRecord } from '../../../../../admin/client/src/contract/types';
import { DirtyRegistryProvider } from '../../../../../admin/client/src/lib/form/dirty';
import { serveState, type State } from '../../components/PageScreen/tests/pageActionsHarness';
import {
  API_ROOT,
  Host,
  createPage,
  pageRoutes,
  seedPageFiles,
} from '../../components/PageScreen/tests/pageScreenHarness';
import { answerWith, record, type Route } from '../../components/PageTree/tests/pageTreeHarness';

export const ADDRESS = 'http://localhost/about-us?stage=Stage&CMSPreview=1';
export const OTHER_ADDRESS = 'http://localhost/contact-us?stage=Stage&CMSPreview=1';
export const SECTION = '/site/admin/site-pages';

const FRAME_TITLE = 'Page preview';
const GROUP_NAME = 'Preview mode';

/** The setup and cleanup that every test of the preview mode needs */
export const setUpModeTests = () => {
  let documentLang = '';
  beforeEach(async () => {
    mockSize(20000);
    documentLang = document.documentElement.lang;
    document.documentElement.lang = 'en';
    await seedPageFiles();
  });
  afterEach(() => {
    cleanup();
    restoreProperties();
    vi.unstubAllGlobals();
    document.documentElement.lang = documentLang;
  });
};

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

/**
 * The section under a browser router at the current URL, so that `window.location` and the router
 * agree. The router is disposed with the test, because it listens to `popstate` on `window`.
 */
export const renderSection = () => {
  vi.stubGlobal('Request', StubRequest);
  const router = createBrowserRouter(
    [
      {
        path: '/',
        element: (
          <DirtyRegistryProvider>
            <UnsavedGuard />
            <Outlet />
            <ToastsContainer />
            <ModalHost />
          </DirtyRegistryProvider>
        ),
        children: [{ path: 'site-pages/*', element: <Host /> }],
      },
    ],
    {
      basename: '/site/admin',
      future: {
        v7_relativeSplatPath: true,
        v7_fetcherPersist: true,
        v7_normalizeFormMethod: true,
        v7_partialHydration: true,
        v7_skipActionErrorRevalidation: true,
      },
    },
  );
  onTestFinished(() => {
    router.dispose();
    window.history.replaceState(null, '', '/');
  });
  const result: RenderResult = render(
    <ApiRootContext.Provider value={API_ROOT}>
      <QueryHost>
        <ToastsProvider>
          <RouterProvider router={router} future={{ v7_startTransition: true }} />
        </ToastsProvider>
      </QueryHost>
    </ApiRootContext.Provider>,
  );
  return { ...result, router };
};

/** Renders the section at an address below it, such as `/edit/15?mode=split` */
export const openSection = (path: string) => {
  window.history.replaceState(null, '', `${SECTION}${path}`);
  return renderSection();
};

export const withPreview = (page: ApiRecord, previewUrl: string): ApiRecord => ({
  ...page,
  meta: { ...page.meta, page: { ...page.meta.page!, previewUrl } },
});

/** Both forms of page 15 in the given state, with the preview address */
export const servePreview = (state: State) => {
  const server = serveState(state);
  server.content = withPreview(server.content, ADDRESS);
  server.settings = withPreview(server.settings, ADDRESS);
  return server;
};

/** The reads of a page whose preview is at the given address */
export const previewRoutes = (
  previewUrl: string,
  options: Parameters<typeof pageRoutes>[0] = {},
): Route[] => [
  [record(options.id ?? 15), answerWith(withPreview(createPage(options), previewUrl))],
  ...pageRoutes(options),
];

export const queryFrame = () => screen.queryByTitle(FRAME_TITLE);

export const findFrame = () => screen.findByTitle(FRAME_TITLE);

/** Waits until one other frame has replaced `previous` */
export const waitForNewFrame = (previous: HTMLElement, address: string) =>
  waitFor(() => {
    const frames = screen.queryAllByTitle(FRAME_TITLE);
    expect(frames).toHaveLength(1);
    expect(frames[0] === previous).toBe(false);
    expect(previous.isConnected).toBe(false);
    expect(frames[0].getAttribute('src')).toBe(address);
  });

export const queryModeGroup = () => screen.queryByRole('group', { name: GROUP_NAME });

const getModeGroup = () => screen.getByRole('group', { name: GROUP_NAME });

export const getModeButton = (name: string) => within(getModeGroup()).getByRole('button', { name });

export const readPressed = () =>
  within(getModeGroup())
    .getAllByRole('button')
    .map((button) => [button.textContent, button.getAttribute('aria-pressed')]);

export const pressed = (mode: 'Edit' | 'Split' | 'Preview') =>
  ['Edit', 'Split', 'Preview'].map((name) => [name, String(name === mode)]);

export const readMode = () => new URLSearchParams(window.location.search).get('mode');
