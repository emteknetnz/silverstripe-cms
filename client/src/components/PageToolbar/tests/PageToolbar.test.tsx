import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  createList,
  findItem,
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import {
  API_ROOT,
  findType,
  getLocationGroup,
  renderAdd,
  stubAdd,
} from '../../AddPage/tests/addPageHarness';
import {
  createPage,
  findHeading,
  pageRoutes,
  seedPageFiles,
} from '../../PageScreen/tests/pageScreenHarness';
import {
  answerWith,
  record,
  root,
  stubRoutes,
  type Route,
} from '../../PageTree/tests/pageTreeHarness';

beforeEach(() => mockSize(20000));

afterEach(() => {
  cleanup();
  restoreProperties();
  vi.unstubAllGlobals();
});

const ADD_ROOT = '/site/admin/site-pages/add/0';

const createOpenPage = (id: number, canAddChildren: boolean) => {
  const page = createPage({ id, title: `Page ${id}` });
  return {
    ...page,
    meta: { ...page.meta, can: { ...page.meta.can, addChildren: canAddChildren } },
  };
};

const openPageRoutes = (canAddChildren: boolean): Route[] => [
  [record(15), answerWith(createOpenPage(15, canAddChildren))],
  ...pageRoutes({ title: 'Page 15' }),
];

const getAddNew = () => screen.getByRole('link', { name: 'Add new' });

const expectAddNew = async (href: string) => {
  await waitFor(() => expect(getAddNew().getAttribute('href')).toBe(href));
  expect(screen.getAllByRole('link', { name: 'Add new' })).toHaveLength(1);
  const tree = screen.getByRole('tree', { name: 'Page tree' });
  expect(getAddNew().compareDocumentPosition(tree) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
};

test.each([
  { name: 'no open page', path: '', canAdd: true, href: ADD_ROOT },
  {
    name: 'a content form that takes children',
    path: 'edit/15',
    canAdd: true,
    href: '/site/admin/site-pages/add/15',
  },
  {
    name: 'a settings form that takes children',
    path: 'settings/15',
    canAdd: true,
    href: '/site/admin/site-pages/add/15',
  },
  { name: 'a page that takes no children', path: 'edit/15', canAdd: false, href: ADD_ROOT },
])('Add new with $name goes to $href', async ({ path, canAdd, href }) => {
  await seedPageFiles();
  stubRoutes(openPageRoutes(canAdd));
  renderAdd(path);
  await findItem('Page 15');
  if (path !== '') {
    await findHeading('Page 15');
  }
  await expectAddNew(href);
});

test('Add new on the add screen goes to the root, not below the parent', async () => {
  stubAdd([[record(6), answerWith(createOpenPage(6, true))]]);
  renderAdd('add/6');
  await findType('Virtual Page');
  await findItem('Page 6');
  await waitFor(() => expect(getLocationGroup().textContent).toContain('Page 6'));
  await expectAddNew(ADD_ROOT);
});

test('Add new goes to the root when the open page cannot be read', async () => {
  const notFound = readFixture('error.fields-row-delete-not-found');
  stubRoutes([
    [record(15), answerWith(notFound, 404)],
    [root({ at: '15' }), answerWith(createList([15]))],
    [root(), answerWith(createList([15]))],
  ]);
  renderAdd('edit/15');
  await screen.findByRole('alert');
  await findItem('Page 15');
  await expectAddNew(ADD_ROOT);
});

test('Add new follows the page that is open', async () => {
  await seedPageFiles();
  const list = answerWith(createList([15, 16]));
  stubRoutes([
    [record(15), answerWith(createOpenPage(15, true))],
    [record(16), answerWith(createOpenPage(16, false))],
    [root(), list],
    [root({ at: '15' }), list],
    [root({ at: '16' }), list],
    ...pageRoutes({ title: 'Page 15' }),
    ...pageRoutes({ id: 16, title: 'Page 16' }),
  ]);
  renderAdd('edit/15');
  await findHeading('Page 15');
  await expectAddNew('/site/admin/site-pages/add/15');
  await userEvent.click(await findItem('Page 16'));
  await findHeading('Page 16');
  await expectAddNew(ADD_ROOT);
});

test('a user who cannot create pages has no Add new link', async () => {
  await seedPageFiles();
  const apiRoot = structuredClone(API_ROOT);
  apiRoot.modules.cms.resources.pages.can.create = false;
  stubRoutes(openPageRoutes(true));
  renderAdd('edit/15', { apiRoot });
  await findHeading('Page 15');
  await findItem('Page 15');
  expect(screen.queryByRole('link', { name: 'Add new' })).toBeNull();
});
