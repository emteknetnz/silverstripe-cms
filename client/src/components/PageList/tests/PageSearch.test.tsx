import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { createList } from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { flush } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  API_ROOT,
  P,
  ROOT_TYPES,
  readLocation,
  renderAdd,
} from '../../AddPage/tests/addPageHarness';
import { findPageName, pageRoutes, seedPageFiles } from '../../PageScreen/tests/pageScreenHarness';
import {
  answerWith,
  children,
  getTree,
  root,
  type Route,
} from '../../PageTree/tests/pageTreeHarness';
import {
  L,
  S,
  findTitle,
  getSearchBox,
  inParent,
  listRequest,
  parentRoute,
  readListReads,
  rows,
  setUpListTests,
  stubList,
} from './pageListHarness';

setUpListTests();

const TYPES_15: Route = [
  { method: 'GET', path: `${P}/15/types`, query: {} },
  answerWith(ROOT_TYPES),
];

const found = rows([{ id: 31, title: 'Gamma' }]);

test.each([
  { from: '', text: 'grand', isSentByEnter: false, request: listRequest({ q: 'grand' }) },
  { from: 'edit/15', text: 'a & b', isSentByEnter: true, request: listRequest({ q: 'a & b' }) },
  { from: '', text: '', isSentByEnter: false, request: inParent(0) },
  { from: '', text: '   ', isSentByEnter: false, request: inParent(0) },
])(
  'the search above the tree opens the list from "$from" with the text "$text"',
  async ({ from, text, isSentByEnter, request }) => {
    await seedPageFiles();
    const requests = stubList([...pageRoutes(), TYPES_15, [request, found]]);
    renderAdd(from);
    if (from !== '') {
      await findPageName();
      await flush();
    }
    const box = getSearchBox('Search pages');
    if (text !== '') {
      await userEvent.type(box, text);
    }
    if (isSentByEnter) {
      await userEvent.type(box, '{Enter}');
    } else {
      await userEvent.click(screen.getByRole('button', { name: 'Search' }));
    }
    await findTitle('Gamma');
    await flush();
    expect(readLocation()).toBe(`${L}/list/0`);
    expect(readListReads(requests)).toEqual([request]);
    expect(getSearchBox().value).toBe(request.query.q ?? '');
  },
);

const NO_CREATE = structuredClone(API_ROOT);
NO_CREATE.modules.cms.resources.pages.can.create = false;

const ANCESTORS = [
  { ID: 2, Title: 'Page 2' },
  { ID: 6, Title: 'Page 6' },
];

const BRANCHES: Route[] = [
  [root({ at: '2' }), answerWith(createList([2], { parents: [2] }))],
  [children(2, { at: '6' }), answerWith(createList([6], { parents: [6] }))],
  [children(6, { at: '15' }), answerWith(createList([15]))],
];

test.each([
  { name: 'no view', from: '', ancestors: [], href: `${S}/list/0`, canCreate: true },
  { name: 'a root page', from: 'edit/15', ancestors: [], href: `${S}/list/0`, canCreate: true },
  {
    name: 'a child page',
    from: 'edit/15',
    ancestors: ANCESTORS,
    href: `${S}/list/6`,
    canCreate: true,
  },
  {
    name: 'the settings of a child page',
    from: 'settings/15',
    ancestors: ANCESTORS,
    href: `${S}/list/6`,
    canCreate: true,
  },
  { name: 'a list', from: 'list/6', ancestors: [], href: `${S}/list/0`, canCreate: true },
  {
    name: 'a user who cannot create',
    from: '',
    ancestors: [],
    href: `${S}/list/0`,
    canCreate: false,
  },
])(
  'the links above the tree go to the tree and the list with $name',
  async ({ from, ancestors, href, canCreate }) => {
    await seedPageFiles();
    stubList([
      ...pageRoutes({ ancestors }),
      ...BRANCHES,
      TYPES_15,
      parentRoute(6),
      [inParent(6), found],
    ]);
    renderAdd(from, { apiRoot: canCreate ? API_ROOT : NO_CREATE });
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'List View' }).getAttribute('href')).toBe(href),
    );
    await waitFor(() => expect(getTree()).toBeTruthy());
    const treeView = screen.getByRole('link', { name: 'Tree View' });
    expect(treeView.getAttribute('href')).toBe(S);
    for (const link of [treeView, screen.getByRole('link', { name: 'List View' })]) {
      expect(link.compareDocumentPosition(getTree())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    }
    // The list view has the search box of its grid instead
    expect(screen.queryByRole('searchbox', { name: 'Search pages' }) === null).toBe(
      from.startsWith('list'),
    );
    expect(screen.queryByRole('link', { name: 'Add new' }) === null).toBe(!canCreate);
  },
);

test('the list view has one search box, and so has the tree view', async () => {
  stubList([[inParent(0), found]]);
  renderAdd('list/0');
  await findTitle('Gamma');
  expect(screen.getAllByRole('searchbox')).toEqual([getSearchBox()]);
  await userEvent.click(screen.getByRole('link', { name: 'Tree View' }));
  await waitFor(() => expect(readLocation()).toBe(L));
  expect(screen.getAllByRole('searchbox')).toEqual([getSearchBox('Search pages')]);
});

test('clearing the search of the page list shows the whole list again', async () => {
  await seedPageFiles();
  const request = listRequest({ q: 'grand' });
  const all = rows([
    { id: 31, title: 'Gamma' },
    { id: 32, title: 'Delta' },
  ]);
  const requests = stubList([...pageRoutes(), TYPES_15, [request, found], [inParent(0), all]]);
  renderAdd('');
  await userEvent.type(getSearchBox('Search pages'), 'grand{Enter}');
  await findTitle('Gamma');
  await flush();
  expect(getSearchBox().value).toBe('grand');
  expect(screen.queryByText('Delta')).toBeNull();
  await userEvent.clear(getSearchBox());
  await userEvent.click(screen.getByRole('button', { name: 'Search' }));
  await findTitle('Delta');
  await flush();
  expect(await findTitle('Gamma')).toBeTruthy();
  expect(getSearchBox().value).toBe('');
  expect(readLocation()).toBe(`${L}/list/0`);
  expect(readListReads(requests)).toEqual([request, inParent(0)]);
});
