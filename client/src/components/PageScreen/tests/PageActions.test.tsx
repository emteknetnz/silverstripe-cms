import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { makeListProbe } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import {
  findItem,
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import type { ApiRecord } from '../../../../../../admin/client/src/contract/types';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  DISABLED,
  ENABLED,
  answerDialog,
  createSettingsState,
  createState,
  findMoreOptions,
  formPatch,
  getButton,
  getMoreOptions,
  listTitled,
  makeDirty,
  openPanel,
  operationRequest,
  queryButton,
  readIfMatch,
  readState,
  readWrites,
  refuse,
  renderActions,
  serveState,
  stubServer,
  type State,
  type View,
} from './pageActionsHarness';
import {
  contentSchema,
  findPageName,
  patchRequest,
  schemaRequest,
  seedPageFiles,
  settingsSchema,
} from './pageScreenHarness';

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

const PUBLISH_BUTTON = /^Publish(ed)?$/;
const PUBLISHED_NOTICE = /^Published Landing page/;

type Row = {
  name: string;
  state: State;
  publish: [string, (string | boolean | null)[]] | null;
  hasUnpublish: boolean;
  change?: (page: ApiRecord) => void;
};

const NO_CAN = {
  edit: false,
  delete: false,
  publish: false,
  unpublish: false,
  archive: false,
  move: false,
  rollback: false,
  addChildren: false,
};

const rows: Row[] = [
  { name: 'draft', state: 'draft', publish: ['Publish', ENABLED], hasUnpublish: false },
  { name: 'modified', state: 'modified', publish: ['Publish', ENABLED], hasUnpublish: true },
  { name: 'published', state: 'published', publish: ['Published', DISABLED], hasUnpublish: true },
  {
    name: 'published with owned changes',
    state: 'published',
    publish: ['Publish', ENABLED],
    hasUnpublish: true,
    change: (page) => {
      page.meta.ownedChanges = true;
    },
  },
  {
    name: 'published with no ownedChanges key',
    state: 'published',
    publish: ['Published', DISABLED],
    hasUnpublish: true,
    change: (page) => {
      delete page.meta.ownedChanges;
    },
  },
  {
    name: 'published that the user may not publish',
    state: 'published',
    publish: null,
    hasUnpublish: true,
    change: (page) => {
      page.meta.can.publish = false;
    },
  },
  {
    name: 'published that the user may not unpublish',
    state: 'published',
    publish: ['Published', DISABLED],
    hasUnpublish: false,
    change: (page) => {
      page.meta.can.unpublish = false;
    },
  },
  {
    name: 'modified that the user may only duplicate',
    state: 'modified',
    publish: null,
    hasUnpublish: false,
    change: (page) => {
      Object.assign(page.meta.can, NO_CAN);
    },
  },
];

test.each(rows)(
  'a $name page shows its actions',
  async ({ state, publish, hasUnpublish, change }) => {
    const server = serveState(state);
    change?.(server.content);
    const requests = stubServer(server);
    await renderActions();
    await findMoreOptions();
    if (publish === null) {
      expect(queryButton(PUBLISH_BUTTON)).toBeNull();
    } else {
      expect(readState(getButton(publish[0]))).toEqual(publish[1]);
    }
    expect(queryButton('Unpublish')).toBeNull();
    await openPanel();
    expect(queryButton('Unpublish') !== null).toBe(hasUnpublish);
    if (publish?.[0] === 'Published' && hasUnpublish && change === undefined) {
      await userEvent.click(getButton('Published'));
      await flush();
      expect(readWrites(requests)).toEqual([]);
    }
  },
);

test.each<{ view: View }>([{ view: 'edit' }, { view: 'settings' }])(
  'the $view form shows the page actions, and Save reads Saved while the form is clean',
  async ({ view }) => {
    stubServer(serveState('published'));
    await renderActions(view);
    await findMoreOptions();
    const saved = getButton('Saved');
    const published = getButton('Published');
    expect(readState(saved)).toEqual(DISABLED);
    expect(readState(published)).toEqual(DISABLED);
    expect(queryButton('Save')).toBeNull();
    expect(saved.compareDocumentPosition(published) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    await makeDirty(view);
    expect(readState(getButton('Save'))).toEqual(ENABLED);
    expect(readState(getButton('Publish'))).toEqual(ENABLED);
    expect(queryButton('Saved')).toBeNull();
    expect(queryButton('Published')).toBeNull();
  },
);

test('publish on a clean form sends the operation alone, and the screen follows the new record', async () => {
  const server = serveState('draft');
  const requests = stubServer(server, [
    [
      operationRequest('publish'),
      () => {
        server.content = createState('published');
        server.tree = listTitled('About us live');
        return json(200, server.content);
      },
    ],
  ]);
  const ListProbe = makeListProbe(['list', '/site/admin/api/cms/pages']);
  await renderActions('edit', <ListProbe />);
  await findItem('Page 15');
  await findMoreOptions();
  await userEvent.click(getButton('Publish'));
  expect(await screen.findByText('Published Landing page "About us"')).toBeTruthy();
  await waitFor(() => expect(document.activeElement).toBe(getButton('Published')));
  expect(readState(getButton('Published'))).toEqual(DISABLED);
  await findItem('About us live');
  await screen.findByText(/^list reads ([2-9]|\d{2,})$/);
  expect(readWrites(requests)).toEqual([operationRequest('publish')]);
  const published = requests.findIndex(({ method }) => method === 'POST');
  expect(requests.slice(published + 1)).toContainEqual(schemaRequest(15));
  await openPanel();
  expect(getButton('Unpublish')).toBeTruthy();
  expect(document.body.textContent).toMatch(/Last published:?\s*03\/08\/2026, 00:07/);
});

test('publish on a dirty form saves first', async () => {
  const server = serveState('published');
  const requests = stubServer(server, [
    [
      patchRequest(15),
      () => {
        server.content = createState('modified', { title: 'About them' });
        server.contentSchema = contentSchema('About them');
        return json(200, server.content);
      },
    ],
    [
      operationRequest('publish'),
      () => {
        server.content = createState('published', { title: 'About them' });
        return json(200, server.content);
      },
    ],
  ]);
  await renderActions();
  await findMoreOptions();
  await makeDirty('edit');
  await userEvent.click(getButton('Publish'));
  expect(await screen.findByText('Published Landing page "About them"')).toBeTruthy();
  await waitFor(() => expect(readState(getButton('Published'))).toEqual(DISABLED));
  await flush();
  expect(requests.filter(({ method }) => method !== 'GET')).toEqual([
    { ...patchRequest(15), body: { Title: 'About them' } },
    { ...operationRequest('publish'), body: {} },
  ]);
  expect((await findPageName()).value).toBe('About them');
});

test('a refused save publishes nothing', async () => {
  const requests = stubServer(serveState('published'), [
    [patchRequest(15), refuse(422, 'validation_failed', 'The title is wrong.', 'Title')],
  ]);
  await renderActions();
  await findMoreOptions();
  await makeDirty('edit');
  await userEvent.click(getButton('Publish'));
  await screen.findByText('The title is wrong.');
  await flush();
  expect(readWrites(requests)).toEqual([patchRequest(15)]);
  expect((await findPageName()).value).toBe('About them');
  expect(screen.queryByText(PUBLISHED_NOTICE)).toBeNull();
  expect(readState(getButton('Publish'))).toEqual(ENABLED);
});

const REFUSAL = 'The operation was refused.';

test.each([
  {
    name: 'publish' as const,
    label: 'Publish',
    state: 'draft' as const,
    status: 422,
    code: 'operation_failed',
  },
  {
    name: 'unpublish' as const,
    label: 'Unpublish',
    state: 'published' as const,
    status: 403,
    code: 'forbidden',
  },
])('a refused $name shows its message', async ({ name, label, state, status, code }) => {
  stubServer(serveState(state), [[operationRequest(name), refuse(status, code, REFUSAL)]]);
  await renderActions();
  await findMoreOptions();
  if (name === 'unpublish') {
    await openPanel();
    await userEvent.click(getButton(label));
    await answerDialog(label);
  } else {
    await userEvent.click(getButton(label));
  }
  expect((await screen.findByText(REFUSAL)).closest('[role="alert"]')).not.toBeNull();
  expect(screen.queryByText(/^(Unp|P)ublished Landing page/)).toBeNull();
  if (name === 'unpublish') {
    await openPanel();
  }
  await waitFor(() => expect(getButton(label).getAttribute('aria-busy')).toBeNull());
  expect(readState(getButton(label))).toEqual(ENABLED);
});

test.each<{ view: View; body: Record<string, unknown> }>([
  { view: 'edit', body: { Title: 'About them' } },
  { view: 'settings', body: { ShowInMenus: false } },
])(
  'unpublish on the $view form keeps the typed values and takes the new token',
  async ({ view, body }) => {
    const server = serveState('published');
    const requests = stubServer(server, [
      [
        operationRequest('unpublish'),
        () => {
          server.content = createState('draft', { token: view === 'edit' ? '"r2"' : '"op"' });
          server.settings = createSettingsState('draft', { token: '"r2"' });
          server.contentSchema = { ...server.contentSchema, etag: '"r2"' };
          server.settingsSchema = { ...server.settingsSchema, etag: '"r2"' };
          return json(200, createState('draft', { token: '"op"' }));
        },
      ],
      [formPatch(view), () => json(200, view === 'edit' ? server.content : server.settings)],
    ]);
    await renderActions(view);
    await findMoreOptions();
    await makeDirty(view);
    await openPanel();
    await userEvent.click(getButton('Unpublish'));
    await answerDialog('Unpublish');
    expect(await screen.findByText('Unpublished Landing page "About us"')).toBeTruthy();
    expect(readWrites(requests)).toEqual([operationRequest('unpublish')]);
    if (view === 'edit') {
      expect((await findPageName()).value).toBe('About them');
    } else {
      const checkbox = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Show in menus?' });
      expect(checkbox.checked).toBe(false);
    }
    const unpublished = requests.findIndex(({ method }) => method === 'POST');
    await waitFor(() =>
      expect(
        requests.slice(unpublished + 1).filter(({ path }) => path.endsWith('/schema')),
      ).toHaveLength(1),
    );
    await waitFor(() => expect(document.activeElement).toBe(getMoreOptions()));
    await waitFor(() => expect(readState(getButton('Publish'))).toEqual(ENABLED));
    await userEvent.click(getButton('Save'));
    await waitFor(() => expect(readIfMatch()).toEqual(['"r2"']));
    expect(requests.filter(({ method }) => method === 'PATCH')).toEqual([
      { ...formPatch(view), body },
    ]);
  },
);

test.each<{ view: View }>([{ view: 'edit' }, { view: 'settings' }])(
  'an edit of the $view form after a publish saves with the new token',
  async ({ view }) => {
    const server = serveState('modified');
    const requests = stubServer(server, [
      [
        operationRequest('publish'),
        () => {
          const token = view === 'edit' ? '"s2"' : '"op"';
          server.content = createState('published', { token });
          server.settings = createSettingsState('published', { token: '"s2"' });
          if (view === 'edit') {
            server.contentSchema = { ...contentSchema(), etag: '"s2"' };
          } else {
            server.settingsSchema = { ...settingsSchema(), etag: '"s2"' };
          }
          return json(200, createState('published', { token: '"op"' }));
        },
      ],
      [formPatch(view), () => json(200, view === 'edit' ? server.content : server.settings)],
    ]);
    await renderActions(view);
    await findMoreOptions();
    await userEvent.click(getButton('Publish'));
    await screen.findByRole('button', { name: 'Published' });
    await flush();
    await makeDirty(view);
    await userEvent.click(getButton('Save'));
    await waitFor(() => expect(readIfMatch()).toEqual(['"s2"']));
    expect(readWrites(requests)).toEqual([operationRequest('publish'), formPatch(view)]);
  },
);
