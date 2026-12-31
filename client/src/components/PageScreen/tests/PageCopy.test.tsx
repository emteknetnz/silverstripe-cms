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
import { record, root, type Route } from '../../PageTree/tests/pageTreeHarness';
import {
  ENABLED,
  answerDialog,
  createState,
  findMoreOptions,
  getButton,
  listTitled,
  makeDirty,
  openPanel,
  operationRequest,
  queryButton,
  readIfMatch,
  readState,
  readWrites,
  renderActions,
  serveState,
  stubServer,
  type Server,
  type View,
} from './pageActionsHarness';
import { expectGuardDialog, renderRouted, setHasChildren } from './pageLeaveHarness';
import {
  contentSchema,
  findHeading,
  findPageName,
  patchRequest,
  readHeadings,
  schemaRequest,
  seedPageFiles,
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

const COPY_TITLE = 'About us copy';

/** The routes of a duplicate: the operation, and the reads of the copy, which is page 40 */
const copyRoutes = (server: Server): Route[] => {
  const copy: ApiRecord = { ...createState('draft', { title: COPY_TITLE }), ID: 40 };
  copy.meta.hasChildren = false;
  const readTree = () => json(200, server.tree);
  return [
    [
      operationRequest('duplicate'),
      () => {
        server.tree = createList([15, 40]);
        return json(200, copy);
      },
    ],
    [record(40), () => json(200, copy)],
    [schemaRequest(40), () => json(200, contentSchema(COPY_TITLE))],
    [root({ at: '40' }), readTree],
  ];
};

const serveParent = () => {
  const server = serveState('published');
  setHasChildren(server, true);
  return server;
};

const chooseAction = async (label: string) => {
  await openPanel();
  await userEvent.click(getButton(label));
};

test.each<{ view: View; label: string; body: Record<string, unknown>; notice: string }>([
  {
    view: 'edit',
    label: 'Duplicate',
    body: {},
    notice: 'Duplicated Landing page "About us copy"',
  },
  {
    view: 'edit',
    label: 'Duplicate with children',
    body: { withChildren: true },
    notice: 'Duplicated Landing page "About us copy" and children',
  },
  {
    view: 'settings',
    label: 'Duplicate',
    body: {},
    notice: 'Duplicated Landing page "About us copy"',
  },
])(
  '$label on the $view form opens the content form of the copy',
  async ({ view, label, body, notice }) => {
    const server = serveParent();
    const requests = stubServer(server, copyRoutes(server));
    const ListProbe = makeListProbe(['list', '/site/admin/api/cms/pages']);
    await renderRouted(view, { extra: <ListProbe /> });
    await findMoreOptions();
    await chooseAction(label);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await findHeading(COPY_TITLE)).toBeTruthy();
    await waitFor(async () => expect((await findPageName()).value).toBe(COPY_TITLE));
    const content = within(screen.getByRole('navigation', { name: 'Page forms' })).getByRole(
      'link',
      { name: 'Content' },
    );
    expect(content.getAttribute('href')).toBe('/site/admin/site-pages/edit/40');
    expect(content.getAttribute('aria-current')).toBe('page');
    expect(await screen.findByText(notice)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    await findItem('Page 40');
    await screen.findByText(/^list reads ([2-9]|\d{2,})$/);
    expect(requests.filter(({ method }) => method !== 'GET')).toEqual([
      { ...operationRequest('duplicate'), body },
    ]);
  },
);

test.each([
  { answer: 'Stay', heading: 'About us', name: 'About them' },
  { answer: 'Leave', heading: COPY_TITLE, name: COPY_TITLE },
])(
  'duplicate on an edited form asks before it leaves, and $answer is followed',
  async ({ answer, heading, name }) => {
    const server = serveParent();
    const requests = stubServer(server, copyRoutes(server));
    await renderRouted();
    await makeDirty('edit');
    await chooseAction('Duplicate');
    await expectGuardDialog();
    expect(readWrites(requests)).toEqual([operationRequest('duplicate')]);
    await answerDialog(answer);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(readHeadings()).toEqual([heading]));
    await waitFor(async () => expect((await findPageName()).value).toBe(name));
    if (answer === 'Stay') {
      expect(await findItem('Page 40')).toBeTruthy();
    }
  },
);

test('Cancel draft changes sends the live version and shows the published values', async () => {
  const server = serveState('modified');
  setHasChildren(server, false);
  server.content.meta.versioned!.liveVersion = 7;
  const requests = stubServer(server, [
    [
      operationRequest('rollback'),
      () => {
        server.content = createState('modified', { title: 'About us live', token: '"r2"' });
        server.content.meta.hasChildren = false;
        server.content.meta.versioned!.liveVersion = 7;
        server.contentSchema = { ...contentSchema('About us live'), etag: '"r2"' };
        server.tree = listTitled('About us live');
        return json(200, server.content);
      },
    ],
    [patchRequest(15), () => json(200, server.content)],
  ]);
  const ListProbe = makeListProbe(['list', '/site/admin/api/cms/pages']);
  await renderActions('edit', <ListProbe />);
  await findItem('Page 15');
  await findMoreOptions();
  await makeDirty('edit');
  await chooseAction('Cancel draft changes');
  await answerDialog('Cancel draft changes');
  expect(await screen.findByText('Rolled back to published version.')).toBeTruthy();
  await waitFor(async () => expect((await findPageName()).value).toBe('About us live'));
  expect(await findHeading('About us live')).toBeTruthy();
  await findItem('About us live');
  await screen.findByText(/^list reads ([2-9]|\d{2,})$/);
  expect(requests.filter(({ method }) => method !== 'GET')).toEqual([
    { ...operationRequest('rollback'), body: { version: 7 } },
  ]);
  await waitFor(() => expect(queryButton('Saved')).not.toBeNull());
  expect(readState(getButton('Publish'))).toEqual(ENABLED);
  await openPanel();
  expect(getButton('Cancel draft changes')).toBeTruthy();
  await makeDirty('edit');
  await userEvent.click(getButton('Save'));
  await waitFor(() => expect(readIfMatch()).toEqual(['"r2"']));
});

test('Cancel draft changes asks with no message from the server, and Cancel sends nothing', async () => {
  const server = serveState('modified');
  setHasChildren(server, false);
  expect(server.content.meta.confirm).not.toHaveProperty('rollback');
  const requests = stubServer(server);
  await renderActions();
  await findMoreOptions();
  await makeDirty('edit');
  await chooseAction('Cancel draft changes');
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('heading', { name: 'Cancel draft changes' })).toBeTruthy();
  expect(within(dialog).getByRole('button', { name: 'Cancel draft changes' })).toBeTruthy();
  expect(
    within(dialog).getByText(
      'Are you sure you want to revert draft to when the page was last published?',
    ),
  ).toBeTruthy();
  await answerDialog('Cancel');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await flush();
  expect(readWrites(requests)).toEqual([]);
  expect((await findPageName()).value).toBe('About them');
});

test('the actions follow the record that is read again', async () => {
  const server = serveState('modified');
  setHasChildren(server, false);
  stubServer(server, [
    [
      operationRequest('unpublish'),
      () => {
        server.content = createState('draft');
        server.content.meta.hasChildren = false;
        return json(200, server.content);
      },
    ],
  ]);
  await renderActions();
  await openPanel();
  expect(getButton('Cancel draft changes')).toBeTruthy();
  expect(getButton('Unpublish and archive')).toBeTruthy();
  await userEvent.click(getButton('Unpublish'));
  await answerDialog('Unpublish');
  expect(await screen.findByText('Unpublished Landing page "About us"')).toBeTruthy();
  await openPanel();
  expect(await screen.findByRole('button', { name: 'Archive' })).toBeTruthy();
  expect(getButton('Duplicate')).toBeTruthy();
  expect(queryButton('Cancel draft changes')).toBeNull();
  expect(queryButton('Unpublish')).toBeNull();
  expect(queryButton('Unpublish and archive')).toBeNull();
});
