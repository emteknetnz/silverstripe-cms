import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  LOWER,
  createList,
  drag,
  findItem,
  getItem,
  mockProperty,
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  createRequest,
  findCreate,
  getName,
  queryCreate,
  readAlerts,
  readLocation,
  renderAdd,
  stubAdd,
  typesRequest,
} from '../../AddPage/tests/addPageHarness';
import PageTree from '../../PageTree/PageTree';
import {
  SECTION_PATH,
  answerWith,
  getTree,
  move,
  record,
  renderInRouter,
  root,
  stubRoutes,
} from '../../PageTree/tests/pageTreeHarness';
import {
  ENABLED,
  answerDialog,
  createState,
  findMoreOptions,
  getButton,
  makeDirty,
  openPanel,
  operationRequest,
  readState,
  readWrites,
  renderActions,
  serveState,
  stubServer,
} from './pageActionsHarness';
import {
  contentSchema,
  createPage,
  findPageName,
  patchRequest,
  schemaRequest,
  seedPageFiles,
} from './pageScreenHarness';

const MSG = 'The server could not be reached. Try again.';
const PUBLISHED_NOTICE = /^Published Landing page/;

const unreachable = () => Promise.reject(new TypeError('Failed to fetch'));

beforeEach(async () => {
  mockSize(20000);
  document.title = '';
  await seedPageFiles();
});

afterEach(() => {
  cleanup();
  restoreProperties();
  vi.unstubAllGlobals();
});

const findMessageAlert = () =>
  waitFor(() =>
    expect(
      screen.queryAllByRole('alert', { hidden: true }).some((a) => a.textContent?.includes(MSG)),
    ).toBe(true),
  );

test('Publish with no connection shows the message, and the retry publishes', async () => {
  let attempts = 0;
  const requests = stubServer(serveState('draft'), [
    [
      operationRequest('publish'),
      () => (attempts++ === 0 ? unreachable() : json(200, createState('published'))),
    ],
  ]);
  await renderActions();
  await findMoreOptions();
  await userEvent.click(getButton('Publish'));
  await findMessageAlert();
  await flush();
  expect(screen.queryByText(PUBLISHED_NOTICE)).toBeNull();
  expect(readState(getButton('Publish'))).toEqual(ENABLED);

  await userEvent.click(getButton('Publish'));
  await screen.findByText(PUBLISHED_NOTICE);
  expect(screen.queryByText(MSG)).toBeNull();
  expect(readWrites(requests)).toEqual([operationRequest('publish'), operationRequest('publish')]);
});

test('Publish on an edited page whose save has no connection publishes nothing', async () => {
  const requests = stubServer(serveState('published'), [[patchRequest(15), unreachable]]);
  await renderActions();
  await findMoreOptions();
  await makeDirty('edit');
  await userEvent.click(getButton('Publish'));
  await findMessageAlert();
  await flush();
  expect(readWrites(requests)).toEqual([patchRequest(15)]);
  expect((await findPageName()).value).toBe('About them');
  expect(readState(getButton('Publish'))).toEqual(ENABLED);
});

test('Archive with no connection shows the message after its question', async () => {
  const requests = stubServer(serveState('draft'), [[operationRequest('archive'), unreachable]]);
  await renderActions();
  await openPanel();
  await userEvent.click(getButton('Archive'));
  await answerDialog('Archive');
  await findMessageAlert();
  await flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect((await findPageName()).value).toBe('About us');
  expect(screen.queryByText(/^Archived/)).toBeNull();
  expect(readWrites(requests)).toEqual([operationRequest('archive')]);
});

test('a drag in the tree with no connection shows the message and keeps the tree', async () => {
  mockProperty('getBoundingClientRect', {
    value: () => ({ top: 0, left: 0, width: 800, height: 100, right: 800, bottom: 100 }),
  });
  stubRoutes([
    [root(), answerWith(createList([1, 2, 3]))],
    [move(1), unreachable],
  ]);
  renderInRouter(<PageTree sectionPath={SECTION_PATH} activeId={null} />);
  await findItem('Page 1');
  await drag(getItem('Page 1'), getItem('Page 3'), LOWER);
  await screen.findByRole('alert');
  await flush();
  expect(readAlerts()).toEqual([MSG]);
  expect(within(getTree()).getAllByRole('treeitem')).toEqual(
    [1, 2, 3].map((id) => getItem(`Page ${id}`)),
  );
});

test('the add screen shows the message when Create has no connection, and the retry creates', async () => {
  let attempts = 0;
  const requests = stubAdd([
    [
      createRequest(),
      () => (attempts++ === 0 ? unreachable() : json(201, createPage({ id: 40, title: 'Fresh' }))),
    ],
    [record(40), answerWith(createPage({ id: 40, title: 'Fresh' }))],
    [schemaRequest(40), answerWith(contentSchema('Fresh'))],
    [root({ at: '40' }), answerWith(createList([6, 7, 40]))],
  ]);
  const posts = () => requests.filter((request) => request.method === 'POST');
  renderAdd('add/0');
  await findCreate();
  await userEvent.type(getName(), 'Fresh');
  await userEvent.click(await findCreate());
  await screen.findByRole('alert');
  await flush();
  expect(readAlerts()).toEqual([MSG]);
  expect(readLocation()).toBe('/site-pages/add/0');
  expect(getName().value).toBe('Fresh');
  expect(getName().readOnly).toBe(false);

  await userEvent.click(await findCreate());
  await waitFor(() => expect(readLocation()).toBe('/site-pages/edit/40'));
  expect(posts().map((request) => request.body)).toEqual([
    { ClassName: 'Page', Title: 'Fresh' },
    { ClassName: 'Page', Title: 'Fresh' },
  ]);
});

test('the add screen shows the message when the page types cannot be read', async () => {
  stubAdd([[typesRequest(), unreachable]]);
  renderAdd('add/0');
  await screen.findByRole('alert');
  await flush();
  expect(readAlerts()).toEqual([MSG]);
  expect(queryCreate()).toBeNull();
});
