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
import { json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  API_ROOT,
  NONE_ALLOWED,
  createRequest,
  findCreate,
  findType,
  getLocationGroup,
  getName,
  getPlace,
  getType,
  readLocation,
  renderAdd,
  stubAdd,
} from '../../AddPage/tests/addPageHarness';
import {
  contentSchema,
  createPage,
  findHeading,
  pageRoutes,
  schemaRequest,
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

const unreadablePageRoutes = (): Route[] => [
  [record(15), answerWith(readFixture('error.fields-row-delete-not-found'), 404)],
  [root({ at: '15' }), answerWith(createList([15]))],
  [root(), answerWith(createList([15]))],
];

/** Page 15 takes children and page 16 does not */
const twoPageRoutes = (): Route[] => {
  const list = answerWith(createList([15, 16]));
  return [
    [record(15), answerWith(createOpenPage(15, true))],
    [record(16), answerWith(createOpenPage(16, false))],
    [root(), list],
    [root({ at: '15' }), list],
    [root({ at: '16' }), list],
    ...pageRoutes({ title: 'Page 15' }),
    ...pageRoutes({ id: 16, title: 'Page 16' }),
  ];
};

const createApiRoot = (canCreate: boolean) => {
  const apiRoot = structuredClone(API_ROOT);
  apiRoot.modules.cms.resources.pages.can.create = canCreate;
  return apiRoot;
};

const queryAddNew = () => screen.queryByRole('link', { name: 'Add new' });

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
  stubRoutes(unreadablePageRoutes());
  renderAdd('edit/15');
  await screen.findByRole('alert');
  await findItem('Page 15');
  await expectAddNew(ADD_ROOT);
});

test('Add new follows the page that is open', async () => {
  await seedPageFiles();
  stubRoutes(twoPageRoutes());
  renderAdd('edit/15');
  await findHeading('Page 15');
  await expectAddNew('/site/admin/site-pages/add/15');
  await userEvent.click(await findItem('Page 16'));
  await findHeading('Page 16');
  await expectAddNew(ADD_ROOT);
});

test('a user who cannot create pages has no Add new link', async () => {
  await seedPageFiles();
  stubRoutes(openPageRoutes(false));
  renderAdd('edit/15', { apiRoot: createApiRoot(false) });
  await findHeading('Page 15');
  await findItem('Page 15');
  expect(screen.queryByRole('link', { name: 'Add new' })).toBeNull();
});

test.each([
  {
    name: 'the root flag and a page that takes children',
    canCreate: true,
    canAdd: true,
    href: '/site/admin/site-pages/add/15',
  },
  {
    name: 'the root flag and a page that takes no children',
    canCreate: true,
    canAdd: false,
    href: ADD_ROOT,
  },
  {
    name: 'no root flag and a page that takes children',
    canCreate: false,
    canAdd: true,
    href: '/site/admin/site-pages/add/15',
  },
  {
    name: 'no root flag and a page that takes no children',
    canCreate: false,
    canAdd: false,
    href: null,
  },
])('Add new with $name', async ({ canCreate, canAdd, href }) => {
  await seedPageFiles();
  stubRoutes(openPageRoutes(canAdd));
  renderAdd('edit/15', { apiRoot: createApiRoot(canCreate) });
  await findHeading('Page 15');
  await findItem('Page 15');
  if (href === null) {
    expect(queryAddNew()).toBeNull();
  } else {
    await expectAddNew(href);
  }
});

test('with no root flag, Add new comes and goes with the open page', async () => {
  await seedPageFiles();
  stubRoutes(twoPageRoutes());
  renderAdd('edit/15', { apiRoot: createApiRoot(false) });
  await findHeading('Page 15');
  await expectAddNew('/site/admin/site-pages/add/15');
  await userEvent.click(await findItem('Page 16'));
  await findHeading('Page 16');
  await waitFor(() => expect(queryAddNew()).toBeNull());
  await userEvent.click(await findItem('Page 15'));
  await findHeading('Page 15');
  await expectAddNew('/site/admin/site-pages/add/15');
});

test.each([
  { name: 'no open page', path: '', isUnreadable: false },
  { name: 'a page that cannot be read', path: 'edit/15', isUnreadable: true },
])('with no root flag, $name gives no Add new link', async ({ path, isUnreadable }) => {
  await seedPageFiles();
  stubRoutes(isUnreadable ? unreadablePageRoutes() : openPageRoutes(true));
  renderAdd(path, { apiRoot: createApiRoot(false) });
  if (isUnreadable) {
    await screen.findByRole('alert');
  }
  await findItem('Page 15');
  expect(queryAddNew()).toBeNull();
  expect(screen.getByRole('link', { name: 'Tree View' })).toBeTruthy();
});

test('the add screen creates below a parent for a user with no root flag', async () => {
  await seedPageFiles();
  let ids = [6, 7];
  const answerList = () => json(200, createList(ids));
  const requests = stubAdd([
    [
      createRequest(6),
      () => {
        ids = [6, 7, 40];
        return json(201, createPage({ id: 40, title: 'Fresh' }));
      },
    ],
    [record(40), answerWith(createPage({ id: 40, title: 'Fresh' }))],
    [schemaRequest(40), answerWith(contentSchema('Fresh'))],
    [root(), answerList],
    [root({ at: '40' }), answerList],
  ]);
  renderAdd('add/6', { apiRoot: createApiRoot(false) });
  await findType('Virtual Page');
  expect(getPlace('Under another page').checked).toBe(true);
  expect(screen.queryByText(NONE_ALLOWED)).toBeNull();
  await userEvent.click(getType('Page'));
  await userEvent.type(getName(), 'Fresh');
  await userEvent.click(await findCreate());
  await waitFor(() => expect(readLocation()).toBe('/site-pages/edit/40'));
  const writes = requests.filter((request) => request.method !== 'GET');
  expect(writes).toEqual([{ ...createRequest(6), body: { ClassName: 'Page', Title: 'Fresh' } }]);
});
