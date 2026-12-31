import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { makeListProbe } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import {
  createList,
  findItem,
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import type { ApiRecord } from '../../../../../../admin/client/src/contract/types';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { children, record, type Route } from '../../PageTree/tests/pageTreeHarness';
import {
  answerDialog,
  findMoreOptions,
  getButton,
  makeDirty,
  openPanel,
  operationRequest,
  readWrites,
  refuse,
  renderActions,
  serveState,
  stubServer,
  type Server,
  type State,
  type View,
} from './pageActionsHarness';
import {
  clickSectionCrumb,
  expectGuardDialog,
  expectLeftForSection,
  queryGuardText,
  renderRouted,
  setHasChildren,
} from './pageLeaveHarness';
import { findPageName, schemaRequest, seedPageFiles } from './pageScreenHarness';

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

const CORE_LABELS = [
  'Unpublish',
  'Cancel draft changes',
  'Duplicate',
  'Duplicate with children',
  'Archive',
  'Unpublish and archive',
];

const queryItem = (name: string) => screen.queryByRole('treeitem', { name });

type MenuRow = {
  name: string;
  state: State;
  labels: string[];
  hasChildren?: boolean;
  change?: (page: ApiRecord) => void;
};

const menuRows: MenuRow[] = [
  { name: 'draft', state: 'draft', labels: ['Duplicate', 'Archive'] },
  {
    name: 'modified',
    state: 'modified',
    labels: ['Unpublish', 'Cancel draft changes', 'Duplicate', 'Unpublish and archive'],
  },
  {
    name: 'modified with children',
    state: 'modified',
    hasChildren: true,
    labels: [
      'Unpublish',
      'Cancel draft changes',
      'Duplicate',
      'Duplicate with children',
      'Unpublish and archive',
    ],
  },
  {
    name: 'published',
    state: 'published',
    labels: ['Unpublish', 'Duplicate', 'Unpublish and archive'],
  },
  {
    name: 'modified with no live version',
    state: 'modified',
    labels: ['Unpublish', 'Duplicate', 'Unpublish and archive'],
    change: (page) => {
      page.meta.versioned!.liveVersion = null;
    },
  },
  {
    name: 'modified that the user may not roll back',
    state: 'modified',
    labels: ['Unpublish', 'Duplicate', 'Unpublish and archive'],
    change: (page) => {
      page.meta.can.rollback = false;
    },
  },
  {
    name: 'published that the user may not archive',
    state: 'published',
    labels: ['Unpublish', 'Duplicate'],
    change: (page) => {
      page.meta.can.archive = false;
    },
  },
  {
    name: 'published with children that the user may not duplicate',
    state: 'published',
    hasChildren: true,
    labels: ['Unpublish', 'Unpublish and archive'],
    change: (page) => {
      page.meta.can.duplicate = false;
    },
  },
  {
    name: 'published with children that the user may duplicate but not edit',
    state: 'published',
    hasChildren: true,
    labels: ['Unpublish', 'Unpublish and archive'],
    change: (page) => {
      page.meta.can.edit = false;
      page.meta.can.duplicate = true;
    },
  },
];

test.each(menuRows)(
  'More options of a $name page lists its actions in order',
  async ({ state, labels, hasChildren = false, change }) => {
    const server = serveState(state);
    setHasChildren(server, hasChildren);
    change?.(server.content);
    stubServer(server);
    await renderActions();
    await openPanel();
    const shown = screen
      .getAllByRole('button')
      .map((button) => button.textContent ?? '')
      .filter((text) => CORE_LABELS.includes(text));
    expect(shown).toEqual(labels);
  },
);

test.each<{ state: State; label: string }>([
  { state: 'draft', label: 'Archive' },
  { state: 'published', label: 'Unpublish and archive' },
])(
  '$label of a $state page asks with the message of the server, and Cancel keeps the edit',
  async ({ state, label }) => {
    const server = serveState(state);
    setHasChildren(server, false);
    server.content.meta.confirm = {
      ...server.content.meta.confirm,
      archive: 'First line.\n\nSecond line?',
    };
    const requests = stubServer(server);
    await renderRouted();
    await makeDirty('edit');
    await openPanel();
    await userEvent.click(getButton(label));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: label })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: label })).toBeTruthy();
    expect(dialog.textContent).toContain('First line.');
    expect(dialog.textContent).toContain('Second line?');
    await answerDialog('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await flush();
    expect(readWrites(requests)).toEqual([]);
    expect((await findPageName()).value).toBe('About them');
    await clickSectionCrumb();
    await expectGuardDialog();
  },
);

/** The answer of an archive, after which the tree holds page 16 alone */
const archiveRoute = (server: Server): Route => [
  operationRequest('archive'),
  () => {
    server.tree = createList([16]);
    return json(200, { id: 15 });
  },
];

const archivePage = async () => {
  await openPanel();
  await userEvent.click(getButton('Unpublish and archive'));
  await answerDialog('Unpublish and archive');
};

test.each<{ view: View }>([{ view: 'edit' }, { view: 'settings' }])(
  'archive of an edited $view form leaves for the section with no unsaved-changes dialog',
  async ({ view }) => {
    const server = serveState('published');
    setHasChildren(server, false);
    server.tree = createList([15, 16]);
    const requests = stubServer(server, [archiveRoute(server)]);
    const ListProbe = makeListProbe(['list', '/site/admin/api/cms/pages']);
    await renderRouted(view, { extra: <ListProbe /> });
    await findItem('Page 15');
    await findMoreOptions();
    await makeDirty(view);
    await archivePage();
    await expectLeftForSection();
    expect(await screen.findByText('Archived Landing page "About us"')).toBeTruthy();
    await screen.findByText(/^list reads ([2-9]|\d{2,})$/);
    await waitFor(() => expect(queryItem('Page 15')).toBeNull());
    expect(await findItem('Page 16')).toBeTruthy();
    await flush();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(queryGuardText()).toBeNull();
    expect(requests.filter(({ method }) => method !== 'GET')).toEqual([
      { ...operationRequest('archive'), body: {} },
    ]);
    const archived = requests.findIndex(({ method }) => method === 'POST');
    const gone = [record(15).path, schemaRequest(15).path];
    expect(requests.slice(archived + 1).filter(({ path }) => gone.includes(path))).toEqual([]);
  },
);

test('archive leaves no error for a branch that was open below the page', async () => {
  const server = serveState('published');
  setHasChildren(server, true);
  server.tree = createList([15, 16], { parents: [15] });
  let isArchived = false;
  const [archive, answerArchive] = archiveRoute(server);
  stubServer(server, [
    [
      archive,
      () => {
        isArchived = true;
        return answerArchive();
      },
    ],
    [
      children(15),
      () =>
        isArchived
          ? refuse(404, 'not_found', 'The address does not exist.')()
          : json(200, createList([151])),
    ],
  ]);
  await renderRouted('edit', { hasToasts: false });
  await userEvent.click(await screen.findByRole('button', { name: 'Expand Page 15' }));
  await findItem('Page 151');
  await archivePage();
  await expectLeftForSection();
  await waitFor(() => expect(queryItem('Page 15')).toBeNull());
  expect(queryItem('Page 151')).toBeNull();
  await flush();
  expect(screen.queryAllByRole('alert')).toEqual([]);
  expect(screen.queryByText('The address does not exist.')).toBeNull();
});

const REFUSAL = 'The operation was refused.';

test.each<{ name: 'archive' | 'rollback' | 'duplicate'; label: string; isAsked: boolean }>([
  { name: 'archive', label: 'Unpublish and archive', isAsked: true },
  { name: 'rollback', label: 'Cancel draft changes', isAsked: true },
  { name: 'duplicate', label: 'Duplicate', isAsked: false },
])('a refused $name shows its message and keeps the edit', async ({ name, label, isAsked }) => {
  const server = serveState('modified');
  setHasChildren(server, false);
  const requests = stubServer(server, [
    [operationRequest(name), refuse(403, 'forbidden', REFUSAL)],
  ]);
  await renderRouted();
  await makeDirty('edit');
  await openPanel();
  await userEvent.click(getButton(label));
  if (isAsked) {
    await answerDialog(label);
  }
  expect((await screen.findByText(REFUSAL)).closest('[role="alert"]')).not.toBeNull();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await flush();
  expect((await findPageName()).value).toBe('About them');
  expect(screen.queryByText(/^(Archived|Duplicated|Rolled back)/)).toBeNull();
  expect(readWrites(requests)).toEqual([operationRequest(name)]);
  await clickSectionCrumb();
  await expectGuardDialog();
});
