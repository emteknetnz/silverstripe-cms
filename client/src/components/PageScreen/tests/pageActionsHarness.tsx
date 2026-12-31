import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { ModalHost } from '../../../../../../admin/client/src/containers/AdminShell/ModalHost';
import { createList } from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import ToastsContainer from '../../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import type { ApiRecord } from '../../../../../../admin/client/src/contract/types';
import { json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  record,
  root,
  stubRoutes,
  type Request,
  type Route,
} from '../../PageTree/tests/pageTreeHarness';
import {
  contentSchema,
  findPageName,
  patchRequest,
  renderPage,
  schemaRequest,
  settingsRequest,
  settingsSchema,
  settingsSchemaRequest,
} from './pageScreenHarness';

export type State = 'draft' | 'modified' | 'published';
export type View = 'edit' | 'settings';

type StateOptions = {
  title?: string;
  token?: string;
  extensions?: string[];
  lastEdited?: string;
  lastPublished?: string | null;
};

const createFrom = (
  name: string,
  state: State,
  {
    title = 'About us',
    token = '"p1"',
    extensions = [],
    lastEdited = '2026-03-09 14:05:06',
    lastPublished = state === 'draft' ? null : '2026-03-08 00:07:00',
  }: StateOptions,
): ApiRecord => {
  const source = readFixture<ApiRecord>(name);
  const { meta } = readFixture<ApiRecord>(`record.page-${state}`);
  return {
    ...source,
    ID: 15,
    meta: {
      ...source.meta,
      status: meta.status,
      ownedChanges: meta.ownedChanges,
      confirm: meta.confirm,
      can: meta.can,
      title,
      typeTitle: 'Landing page',
      ancestors: [],
      extensions,
      etag: token,
      page: meta.page,
      versioned: { ...meta.versioned!, lastEdited, lastPublished },
    },
  };
};

/** Page 15 as the content form reads it, in the given state */
export const createState = (state: State, options: StateOptions = {}): ApiRecord => ({
  ...createFrom(`record.page-${state}`, state, options),
  Title: options.title ?? 'About us',
});

export const createSettingsState = (state: State, options: StateOptions = {}): ApiRecord =>
  createFrom('record.page-settings', state, options);

export const listTitled = (title: string) => {
  const list = createList([15]);
  return { ...list, items: list.items.map((item) => ({ ...item, Title: title })) };
};

/** What the reads answer. A write route changes it, so later reads answer the change */
export const createServer = (content: ApiRecord, settings: ApiRecord) => ({
  content,
  settings,
  contentSchema: contentSchema(),
  settingsSchema: settingsSchema(),
  tree: createList([15]),
});

export type Server = ReturnType<typeof createServer>;

export const serveState = (state: State, options: StateOptions = {}) =>
  createServer(createState(state, options), createSettingsState(state, options));

export const operationRequest = (
  name: 'publish' | 'unpublish' | 'archive' | 'duplicate' | 'rollback',
): Request => ({
  method: 'POST',
  path: `${record(15).path}:${name}`,
  query: {},
});

export const formPatch = (view: View) =>
  patchRequest(15, view === 'settings' ? { variant: 'settings' } : {});

export const stubServer = (server: Server, writes: Route[] = []) => {
  const readTree = () => json(200, server.tree);
  return stubRoutes([
    ...writes,
    [record(15), () => json(200, server.content)],
    [schemaRequest(15), () => json(200, server.contentSchema)],
    [settingsRequest(15), () => json(200, server.settings)],
    [settingsSchemaRequest(15), () => json(200, server.settingsSchema)],
    [root({ at: '15' }), readTree],
    [root(), readTree],
  ]);
};

export const refuse = (status: number, code: string, value: string, field?: string) => () =>
  json(status, {
    status: 'error',
    errors: [{ type: 'error', code, value, ...(field === undefined ? {} : { field }) }],
  });

/** Every request but the reads, without the body */
export const readWrites = (requests: Request[]): Request[] =>
  requests
    .filter(({ method }) => method !== 'GET')
    .map(({ method, path, query }) => ({ method, path, query }));

export const readIfMatch = () =>
  vi
    .mocked(fetch)
    .mock.calls.filter(([, init]) => init?.method === 'PATCH')
    .map(([, init]) => new Headers(init?.headers).get('If-Match'));

/** The page screen with the notice area and the modal host that the shell gives it */
export const renderActions = async (view: View = 'edit', extra?: ReactNode) => {
  renderPage(`${view}/15`, {
    extra: (
      <>
        <ToastsContainer />
        <ModalHost />
        {extra}
      </>
    ),
  });
  if (view === 'edit') {
    await findPageName();
  } else {
    await screen.findByRole('checkbox', { name: 'Show in menus?' });
  }
};

export const findMoreOptions = () => screen.findByRole('button', { name: 'More options' });

// `hidden`, because the button is behind the modal while a dialog shows
export const getMoreOptions = () =>
  screen.getByRole('button', { name: 'More options', hidden: true });

export const openPanel = async () => userEvent.click(await findMoreOptions());

export const queryButton = (name: string | RegExp) => screen.queryByRole('button', { name });

export const getButton = (name: string) => screen.getByRole('button', { name });

export const readState = (button: HTMLElement) => [
  button.getAttribute('aria-disabled'),
  button.hasAttribute('disabled'),
];

export const ENABLED = [null, false];
export const DISABLED = ['true', false];

export const answerDialog = async (name: string) =>
  userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name }));

/** Changes one value of the open form */
export const makeDirty = async (view: View) => {
  if (view === 'edit') {
    const input = await findPageName();
    await userEvent.clear(input);
    await userEvent.type(input, 'About them');
  } else {
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show in menus?' }));
  }
};
