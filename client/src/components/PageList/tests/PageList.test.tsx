import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { seedExtension } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import {
  drag,
  findItem,
  getItem,
  MIDDLE,
  mockProperty,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import { flush } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  API_ROOT,
  P,
  ROOT_TYPES,
  readLocation,
  renderAdd,
} from '../../AddPage/tests/addPageHarness';
import {
  createPage,
  pageRoutes,
  readHeadings,
  seedPageFiles,
} from '../../PageScreen/tests/pageScreenHarness';
import {
  answerWith,
  getTree,
  move,
  readCurrentItems,
  record,
  root,
} from '../../PageTree/tests/pageTreeHarness';
import {
  L,
  S,
  findTitle,
  getRow,
  getSearchBox,
  getTable,
  inParent,
  listRequest,
  parentRoute,
  readListReads,
  rows,
  setUpListTests,
  stubList,
} from './pageListHarness';

setUpListTests();

const NOT_YET = 'This section is not available yet.';

test.each([
  { path: 'list/0', id: 0, heading: 'Site pages', documentTitle: 'Site pages' },
  { path: 'list/6', id: 6, heading: 'Page 6', documentTitle: 'Page 6 - Site pages' },
])(
  '$path lists the pages of its parent under the heading $heading',
  async ({ path, id, heading, documentTitle }) => {
    const requests = stubList([parentRoute(6), [inParent(id), rows([{ id: 31, title: 'Gamma' }])]]);
    renderAdd(path);
    await findTitle('Gamma');
    await findItem('Page 1');
    await flush();
    expect(readListReads(requests)).toEqual([inParent(id)]);
    await waitFor(() => expect(readHeadings()).toEqual([heading]));
    await waitFor(() => expect(document.title).toBe(documentTitle));
    expect(screen.getByRole('table', { name: heading })).toBeTruthy();
    expect(getTree()).toBeTruthy();
    expect(readCurrentItems()).toEqual([]);
    expect(screen.queryByText(NOT_YET)).toBeNull();
  },
);

test('a search in the URL covers all pages', async () => {
  const requests = stubList([
    parentRoute(6),
    [listRequest({ q: 'grand' }), rows([{ id: 15, title: 'Grandchild' }])],
  ]);
  renderAdd('list/6?q=grand');
  await findTitle('Grandchild');
  await flush();
  expect(readListReads(requests)).toEqual([listRequest({ q: 'grand' })]);
  expect(readHeadings()).toEqual(['Page 6']);
  expect(getSearchBox().value).toBe('grand');
});

test('the search box of the list searches all pages from the first page and keeps the focus', async () => {
  const requests = stubList([
    parentRoute(6),
    [inParent(6, { offset: '20' }), rows([{ id: 41, title: 'Last' }], 21)],
    [listRequest({ q: 'grand' }), rows([{ id: 15, title: 'Grandchild' }])],
    [inParent(6), rows([{ id: 31, title: 'Gamma' }])],
  ]);
  renderAdd('list/6?offset=20');
  await findTitle('Last');
  await userEvent.type(getSearchBox(), 'grand{Enter}');
  await findTitle('Grandchild');
  await flush();
  expect(readListReads(requests).at(-1)).toEqual(listRequest({ q: 'grand' }));
  expect(document.activeElement).toBe(getSearchBox());
  expect(readLocation()).toBe(`${L}/list/6`);
  await userEvent.clear(getSearchBox());
  await userEvent.type(getSearchBox(), '{Enter}');
  await findTitle('Gamma');
  expect(within(getTable()).queryByRole('link', { name: 'Grandchild' })).toBeNull();
});

test('a row shows the children link, the title and its status, the type and the date', async () => {
  stubList([
    [
      inParent(0),
      rows([
        { id: 21, title: 'Alpha', lastEdited: '2026-09-03 14:05:00' },
        { id: 22, title: 'Beta', status: 'modified', hasChildren: true },
        { id: 23, title: 'Gamma', status: 'draft' },
        { id: 24, title: 'Delta', status: 'not_localised', typeTitle: 'Redirector Page' },
      ]),
    ],
  ]);
  renderAdd('list/0');
  await findTitle('Alpha');
  const table = getTable();
  // Leaves out the selection column, whose header and cells hold a checkbox
  const isColumn = (element: HTMLElement) => within(element).queryByRole('checkbox') === null;
  const headers = within(table).getAllByRole('columnheader').filter(isColumn);
  expect(headers.map((header) => header.textContent)).toEqual([
    'Children',
    'Title',
    'Record type',
    'Last updated',
    '',
  ]);
  expect(headers.map((header) => within(header).queryByRole('button') !== null)).toEqual([
    false,
    true,
    false,
    true,
    false,
  ]);
  const childrenLinks = within(table).getAllByRole('link', { name: /^Show children of/ });
  expect(childrenLinks).toEqual([
    within(table).getByRole('link', { name: 'Show children of Beta' }),
  ]);
  expect(childrenLinks[0].getAttribute('href')).toBe(`${S}/list/22`);
  const titles = ['Alpha', 'Beta', 'Gamma', 'Delta'];
  expect(
    titles.map((name) => within(table).getByRole('link', { name }).getAttribute('href')),
  ).toEqual([`${S}/edit/21`, `${S}/edit/22`, `${S}/edit/23`, `${S}/edit/24`]);
  const cells = titles.map((title) => within(getRow(title)).getAllByRole('cell').filter(isColumn));
  expect([0, 2, 3].map((index) => cells[index][0].textContent)).toEqual(['', '', '']);
  expect(cells[0][1].textContent).toBe('Alpha');
  expect(cells[1][1].textContent).toMatch(/^Beta\s*Modified$/);
  expect(cells[2][1].textContent).toMatch(/^Gamma\s*Draft$/);
  expect(cells[3][1].textContent).toMatch(/^Delta\s*Not localised$/);
  expect(cells.map((row) => row[2].textContent)).toEqual([
    'Page',
    'Page',
    'Page',
    'Redirector Page',
  ]);
  expect(cells[0][3].textContent).toBe('09/03/2026, 14:05');
});

test('a list sorts by "Last updated" both ways and by "Title"', async () => {
  const page = rows([{ id: 31, title: 'Gamma' }]);
  const requests = stubList([
    parentRoute(6),
    [inParent(6), page],
    [inParent(6, { sort: 'LastEdited' }), page],
    [inParent(6, { sort: '-LastEdited' }), page],
    [inParent(6, { sort: 'Title' }), page],
  ]);
  renderAdd('list/6');
  await findTitle('Gamma');
  const clicks = ['Last updated', 'Last updated', 'Title'];
  for (const [index, name] of clicks.entries()) {
    await userEvent.click(within(getTable()).getByRole('button', { name }));
    await waitFor(() => expect(readListReads(requests)).toHaveLength(index + 2));
  }
  expect(readListReads(requests).map((request) => request.query.sort)).toEqual([
    undefined,
    'LastEdited',
    '-LastEdited',
    'Title',
  ]);
  expect(readListReads(requests).map((request) => request.query['filter[ParentID]'])).toEqual([
    '6',
    '6',
    '6',
    '6',
  ]);
});

test('a row has "Edit" or "View" and no "Delete"', async () => {
  await seedPageFiles();
  stubList([
    ...pageRoutes({ id: 22, title: 'Beta', canEdit: false }),
    [{ method: 'GET', path: `${P}/22/types`, query: {} }, answerWith(ROOT_TYPES)],
    [
      inParent(0),
      rows([
        { id: 21, title: 'Alpha' },
        { id: 22, title: 'Beta', canEdit: false },
      ]),
    ],
  ]);
  renderAdd('list/0');
  await findTitle('Alpha');
  const alpha = within(getRow('Alpha'));
  const beta = within(getRow('Beta'));
  expect(alpha.getByRole('button', { name: 'Edit' })).toBeTruthy();
  expect(alpha.queryByRole('button', { name: 'View' })).toBeNull();
  expect(beta.getByRole('button', { name: 'View' })).toBeTruthy();
  expect(beta.queryByRole('button', { name: 'Edit' })).toBeNull();
  expect(within(getTable()).queryByRole('button', { name: 'Delete' })).toBeNull();
  await userEvent.click(beta.getByRole('button', { name: 'View' }));
  await waitFor(() => expect(readLocation()).toBe(`${L}/edit/22`));
});

test.each([
  { path: 'list/0', request: inParent(0), href: `${S}/add/0` },
  { path: 'list/6', request: inParent(6), href: `${S}/add/6` },
  { path: 'list/6?q=grand', request: listRequest({ q: 'grand' }), href: `${S}/add/6` },
])('the "Add" link of $path goes to $href', async ({ path, request, href }) => {
  stubList([parentRoute(6), [request, rows([{ id: 31, title: 'Gamma' }])]]);
  renderAdd(path);
  await findTitle('Gamma');
  expect(screen.getByRole('link', { name: 'Add' }).getAttribute('href')).toBe(href);
});

test('the list goes down to children and back up a level', async () => {
  stubList([
    parentRoute(6, 'Alpha'),
    parentRoute(14, 'Beta', [{ ID: 6, Title: 'Alpha' }]),
    [inParent(0), rows([{ id: 6, title: 'Alpha', hasChildren: true }])],
    [inParent(6), rows([{ id: 14, title: 'Beta', hasChildren: true }])],
    [inParent(14), rows([{ id: 31, title: 'Gamma' }])],
  ]);
  renderAdd('list/0');
  const expectList = async (path: string, heading: string, row: string) => {
    await findTitle(row);
    await waitFor(() => expect(readHeadings()).toEqual([heading]));
    expect(readLocation()).toBe(`${L}/${path}`);
  };
  const goUp = async () =>
    userEvent.click(await screen.findByRole('link', { name: 'Navigate up a level' }));
  await expectList('list/0', 'Site pages', 'Alpha');
  expect(screen.queryByRole('link', { name: 'Navigate up a level' })).toBeNull();
  await userEvent.click(screen.getByRole('link', { name: 'Show children of Alpha' }));
  await expectList('list/6', 'Alpha', 'Beta');
  await userEvent.click(screen.getByRole('link', { name: 'Show children of Beta' }));
  await expectList('list/14', 'Beta', 'Gamma');
  await goUp();
  await expectList('list/6', 'Alpha', 'Beta');
  await goUp();
  await expectList('list/0', 'Site pages', 'Alpha');
  expect(screen.queryByRole('link', { name: 'Navigate up a level' })).toBeNull();
});

test('another parent starts on its first page with no search and nothing selected', async () => {
  const url = '/_resources/page-list/mark.js';
  await seedExtension(url, {
    updateBulkActions: (actions: unknown[]) => [
      ...actions,
      { name: 'mark', label: 'Mark', onClick: vi.fn() },
    ],
  });
  const apiRoot = structuredClone(API_ROOT);
  apiRoot.modules.cms.resources.pages.extensions = [url];
  const beta = { id: 14, title: 'Beta', hasChildren: true };
  const requests = stubList([
    parentRoute(6),
    parentRoute(14, 'Beta', [{ ID: 6, Title: 'Page 6' }]),
    [listRequest({ q: 'a', offset: '20', sort: '-Title' }), rows([beta], 21)],
    [inParent(14), rows([beta, { id: 31, title: 'Gamma' }])],
  ]);
  renderAdd('list/6?offset=20&sort=-Title&q=a', { apiRoot });
  await findTitle('Beta');
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Beta' }));
  await userEvent.click(screen.getByRole('link', { name: 'Show children of Beta' }));
  await findTitle('Gamma');
  await flush();
  expect(readListReads(requests).at(-1)).toEqual(inParent(14));
  expect(getSearchBox().value).toBe('');
  expect(
    within(getTable())
      .getAllByRole<HTMLInputElement>('checkbox')
      .filter((box) => box.checked),
  ).toEqual([]);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Mark' }).disabled).toBe(true);
});

test('the search box follows the search in the URL', async () => {
  stubList([
    [listRequest({ q: 'grand' }), rows([{ id: 15, title: 'Grandchild' }])],
    [inParent(0), rows([{ id: 21, title: 'Alpha' }])],
  ]);
  renderAdd('list/0?q=grand');
  await findTitle('Grandchild');
  await userEvent.click(screen.getByRole('link', { name: 'List View' }));
  await findTitle('Alpha');
  expect(getSearchBox().value).toBe('');
  expect(within(getTable()).queryByRole('link', { name: 'Grandchild' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  await findTitle('Grandchild');
  expect(getSearchBox().value).toBe('grand');
});

test('a parent that cannot be read shows its error in place of the list', async () => {
  stubList([
    [record(99), answerWith(readFixture('error.fields-row-delete-not-found'), 404)],
    [inParent(99), rows([])],
  ]);
  renderAdd('list/99');
  await screen.findByRole('alert');
  await findItem('Page 1');
  await flush();
  expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
    'The address does not exist.',
  ]);
  expect(screen.queryByRole('table')).toBeNull();
  expect(readHeadings()).toEqual(['Site pages']);
  await waitFor(() => expect(document.title).toBe('Site pages'));
  expect(getTree()).toBeTruthy();
});

test.each([{ path: 'list' }, { path: 'list/-1' }, { path: 'list/1.5' }, { path: 'list/abc' }])(
  '$path is not found and lists nothing',
  async ({ path }) => {
    const requests = stubList([]);
    renderAdd(path);
    await findItem('Page 1');
    await flush();
    expect(screen.getByText('This page could not be found.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(requests).toEqual([root()]);
  },
);

test('a move in the tree reads the list beside it again', async () => {
  mockProperty('getBoundingClientRect', {
    value: () => ({ top: 0, left: 0, width: 800, height: 100, right: 800, bottom: 100 }),
  });
  const alpha = { id: 2, title: 'Alpha' };
  const beta = { id: 1, title: 'Beta' };
  let isMoved = false;
  const requests = stubList([
    [move(2), answerWith(createPage({ id: 2, title: 'Alpha' }))],
    [inParent(0), () => rows(isMoved ? [{ ...beta, hasChildren: true }] : [alpha, beta])()],
  ]);
  renderAdd('list/0');
  await findTitle('Alpha');
  await findItem('Page 2');
  isMoved = true;
  await drag(getItem('Page 2'), getItem('Page 1'), MIDDLE);
  await waitFor(() => expect(within(getTable()).queryByRole('link', { name: 'Alpha' })).toBeNull());
  expect(within(getTable()).getByRole('link', { name: 'Show children of Beta' })).toBeTruthy();
  expect(readListReads(requests)).toEqual([inParent(0), inParent(0)]);
});
