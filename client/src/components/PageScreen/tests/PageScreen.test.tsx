import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { expectConsole } from '../../../../../../../../tests/setup/console-guard';
import { makeReadOnly } from '../../../../../../admin/client/src/containers/AdminShell/form/recordValues';
import { seedExtension } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import {
  createDeferred,
  createList,
  findItem,
  getItem,
  mockSize,
  readInvalidPagingErrors,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import type { ApiRecord } from '../../../../../../admin/client/src/contract/types';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  answerWith,
  children,
  getTree,
  record,
  root,
  stubRoutes,
  type Route,
} from '../../PageTree/tests/pageTreeHarness';
import {
  contentSchema,
  createPage,
  createSettings,
  findHeading,
  findPageName,
  pageRoutes,
  patchRequest,
  readHeadings,
  readLinks,
  renderPage,
  schemaRequest,
  seedPageFiles,
  settingsRequest,
  settingsSchemaRequest,
} from './pageScreenHarness';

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

const NOT_YET = 'This section is not available yet.';
const HINT = 'Choose a page in the tree to edit it.';

const waitForTitle = (title: string) => waitFor(() => expect(document.title).toBe(title));

const queryPageName = () => screen.queryByRole('textbox', { name: 'Page name' });

/** A list of the tree root whose one item, page 15, has another title */
const listTitled = (title: string) => {
  const list = createList([15]);
  return { ...list, items: list.items.map((item) => ({ ...item, Title: title })) };
};

test.each([{ view: 'edit' }, { view: 'settings' }])(
  'the $view form of a page shows one h1, the page type and the browser title',
  async ({ view }) => {
    stubRoutes(pageRoutes());
    renderPage(`${view}/15`);
    await findHeading('About us');
    expect(readHeadings()).toEqual(['About us']);
    expect(await screen.findByText('Landing page')).toBeTruthy();
    await waitForTitle('About us - Site pages');
    expect(screen.queryByText(NOT_YET)).toBeNull();
    expect(getTree()).toBeTruthy();
  },
);

test('the page screen has no h1 while the page loads', async () => {
  const pageRead = createDeferred<void>();
  stubRoutes([
    [record(15), () => pageRead.promise.then(() => json(200, createPage()))],
    ...pageRoutes(),
  ]);
  renderPage('edit/15');
  await flush();
  expect(readHeadings()).toEqual([]);
  expect(document.title).toBe('Site pages');
  pageRead.resolve();
  await findHeading('About us');
  expect(readHeadings()).toEqual(['About us']);
  await waitForTitle('About us - Site pages');
});

test.each([{ view: 'edit' }, { view: 'settings' }])(
  'updateTitle changes the heading and the browser title of the $view form',
  async ({ view }) => {
    // One URL for each row, because the module cache keeps the first object of a URL
    const url = `/page-title-ext-${view}.js`;
    const updateTitle = vi.fn(
      (title: string, page: ApiRecord) => `${title} [${page.meta.status}, ${String(page.Title)}]`,
    );
    await seedExtension(url, { updateTitle });
    stubRoutes(pageRoutes({ extensions: [url] }));
    renderPage(`${view}/15`);
    await findHeading('About us [published, About us]');
    expect(readHeadings()).toEqual(['About us [published, About us]']);
    await waitForTitle('About us [published, About us] - Site pages');
    expect(updateTitle.mock.calls[0][0]).toBe('About us');
  },
);

test('an updateTitle that returns no string leaves the heading as it was', async () => {
  const errors = vi.spyOn(console, 'error');
  await seedExtension('/bad-title-ext.js', { updateTitle: () => undefined });
  stubRoutes(pageRoutes({ extensions: ['/bad-title-ext.js'] }));
  renderPage('edit/15');
  await findHeading('About us');
  await findPageName();
  await flush();
  expect(readHeadings()).toEqual(['About us']);
  const logged = errors.mock.calls.filter((args) =>
    args.map(String).join(' ').includes('updateTitle'),
  );
  expect(logged.length).toBeGreaterThan(0);
  // One for each logged call, because the number of renders is not fixed
  logged.forEach(() => expectConsole('error', 'updateTitle'));
});

test.each([{ view: 'edit' }, { view: 'settings' }])(
  'the breadcrumb of the $view form links the section and each ancestor, root first',
  async ({ view }) => {
    const ancestors = [
      { ID: 6, Title: 'Services' },
      { ID: 14, Title: 'Training' },
    ];
    stubRoutes([
      ...pageRoutes({ ancestors }),
      [root({ at: '6' }), answerWith(createList([6], { parents: [6] }))],
      [children(6, { at: '14' }), answerWith(createList([14], { parents: [14] }))],
      [children(14, { at: '15' }), answerWith(createList([15]))],
    ]);
    renderPage(`${view}/15`);
    await findHeading('About us');
    expect(readLinks('Breadcrumb')).toEqual([
      ['Site pages', '/site/admin/site-pages'],
      ['Services', '/site/admin/site-pages/edit/6'],
      ['Training', '/site/admin/site-pages/edit/14'],
    ]);
  },
);

test.each([
  { view: 'edit', open: 'Content' },
  { view: 'settings', open: 'Settings' },
])('the form links name the open form on $view', async ({ view, open }) => {
  stubRoutes(pageRoutes());
  renderPage(`${view}/15`);
  await findHeading('About us');
  expect(readLinks('Page forms')).toEqual([
    ['Content', '/site/admin/site-pages/edit/15'],
    ['Settings', '/site/admin/site-pages/settings/15'],
    ['History', '/site/admin/site-pages/history/15'],
  ]);
  const current = within(screen.getByRole('navigation', { name: 'Page forms' }))
    .getAllByRole('link')
    .filter((link) => link.hasAttribute('aria-current'));
  expect(current.map((link) => [link.textContent, link.getAttribute('aria-current')])).toEqual([
    [open, 'page'],
  ]);
});

test('each form reads its own schema, and the Settings link changes the form in place', async () => {
  const requests = stubRoutes(pageRoutes());
  renderPage('edit/15');
  expect((await findPageName()).value).toBe('About us');
  expect(requests).toContainEqual(schemaRequest(15));
  expect(requests.filter((request) => 'variant' in request.query)).toEqual([]);
  await userEvent.click(screen.getByRole('link', { name: 'Settings' }));
  expect(await screen.findByRole('combobox', { name: 'Page type' })).toBeTruthy();
  expect(queryPageName()).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Page location' })).toBeNull();
  expect(requests).toContainEqual(settingsSchemaRequest(15));
});

test('the tree and the page screen send one request for the page', async () => {
  const requests = stubRoutes(pageRoutes());
  renderPage('settings/15');
  await findHeading('About us');
  await screen.findByRole('combobox', { name: 'Page type' });
  await findItem('Page 15');
  await flush();
  expect(
    requests.filter((request) => JSON.stringify(request) === JSON.stringify(record(15))),
  ).toHaveLength(1);
  expect(readHeadings()).toEqual(['About us']);
});

/** Routes whose page and tree change when the page is saved */
const savingRoutes = (
  query: Record<string, string>,
  after: { page: ApiRecord; answer: ApiRecord; treeTitle: string },
): Route[] => {
  let page = createPage();
  let tree = createList([15]);
  const readTree = () => json(200, tree);
  return [
    [record(15), () => json(200, page)],
    [schemaRequest(15), () => json(200, contentSchema(String(page.Title)))],
    [root({ at: '15' }), readTree],
    [root(), readTree],
    [
      patchRequest(15, query),
      () => {
        page = after.page;
        tree = listTitled(after.treeTitle);
        return json(200, after.answer);
      },
    ],
    ...pageRoutes(),
  ];
};

const savePageName = async (name: string) => {
  const input = await findPageName();
  await userEvent.clear(input);
  await userEvent.type(input, name);
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
};

test('a save of the content form reloads the heading, the browser title and the tree', async () => {
  const saved = createPage({ title: 'About them' });
  const requests = stubRoutes(
    savingRoutes({}, { page: saved, answer: saved, treeTitle: 'About them' }),
  );
  renderPage('edit/15');
  await findItem('Page 15');
  await savePageName('About them');
  await findHeading('About them');
  await findItem('About them');
  expect(requests.filter((request) => request.method === 'PATCH')).toEqual([
    { ...patchRequest(15), body: { Title: 'About them' } },
  ]);
  expect(readHeadings()).toEqual(['About them']);
  await waitForTitle('About them - Site pages');
  expect(screen.queryByRole('treeitem', { name: 'Page 15' })).toBeNull();
  expect((await findPageName()).value).toBe('About them');
});

test('a save of the settings form uses its variant and reloads the tree', async () => {
  const answer = { ...createSettings(), ShowInMenus: false };
  const requests = stubRoutes(
    savingRoutes({ variant: 'settings' }, { page: createPage(), answer, treeTitle: 'Hidden page' }),
  );
  renderPage('settings/15');
  await findItem('Page 15');
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Show in menus?' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await findItem('Hidden page')).toBeTruthy();
  expect(requests.filter((request) => request.method === 'PATCH')).toEqual([
    { ...patchRequest(15, { variant: 'settings' }), body: { ShowInMenus: false } },
  ]);
});

test('a failed second read of the page keeps the form', async () => {
  let isSaved = false;
  const failure = {
    status: 'error',
    errors: [{ type: 'error', code: 'server_error', value: 'The server failed.' }],
  };
  const requests = stubRoutes([
    [record(15), () => (isSaved ? json(500, failure) : json(200, createPage()))],
    [schemaRequest(15), () => json(200, contentSchema(isSaved ? 'About them' : 'About us'))],
    [
      patchRequest(15),
      () => {
        isSaved = true;
        return json(200, createPage({ title: 'About them' }));
      },
    ],
    ...pageRoutes(),
  ]);
  renderPage('edit/15');
  await savePageName('About them');
  await waitFor(() => {
    const patched = requests.findIndex((request) => request.method === 'PATCH');
    expect(patched).toBeGreaterThan(-1);
    expect(requests.slice(patched + 1)).toContainEqual(record(15));
  });
  await flush();
  expect((await findPageName()).value).toBe('About them');
  expect(readHeadings()).toHaveLength(1);
  expect(screen.queryByText('The server failed.')).toBeNull();
});

test('another page on the same mounted section shows that page', async () => {
  const list = answerWith(createList([15, 16]));
  stubRoutes([
    [root({ at: '15' }), list],
    [root({ at: '16' }), list],
    [root(), list],
    ...pageRoutes(),
    ...pageRoutes({ id: 16, title: 'Contact us', typeTitle: 'Error page' }),
  ]);
  renderPage('edit/15');
  await findPageName();
  await findItem('Page 16');
  const tree = getTree();
  await userEvent.click(getItem('Page 16'));
  await findHeading('Contact us');
  await waitFor(async () => expect((await findPageName()).value).toBe('Contact us'));
  expect(readHeadings()).toEqual(['Contact us']);
  expect(screen.getByText('Error page')).toBeTruthy();
  expect(screen.queryByText('Landing page')).toBeNull();
  await waitForTitle('Contact us - Site pages');
  expect(screen.getByRole('link', { name: 'Settings' }).getAttribute('href')).toBe(
    '/site/admin/site-pages/settings/16',
  );
  expect(getTree()).toBe(tree);
});

test('leaving the page for the section gives the section its title back', async () => {
  stubRoutes(pageRoutes());
  renderPage('edit/15');
  await findHeading('About us');
  await userEvent.click(
    within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', {
      name: 'Site pages',
    }),
  );
  expect(await screen.findByText(HINT)).toBeTruthy();
  expect(readHeadings()).toEqual(['Site pages']);
  await waitForTitle('Site pages');
  expect(queryPageName()).toBeNull();
});

test.each([{ view: 'edit' }, { view: 'settings' }])(
  'a page that cannot be read shows the message and the tree on $view',
  async ({ view }) => {
    const missing = answerWith(
      {
        status: 'error',
        errors: [{ type: 'error', code: 'not_found', value: 'The resource does not exist.' }],
      },
      404,
    );
    stubRoutes([
      [record(15), missing],
      [settingsRequest(15), missing],
      [schemaRequest(15), missing],
      [settingsSchemaRequest(15), missing],
      [root({ at: '15' }), answerWith({ status: 'error', errors: readInvalidPagingErrors() }, 400)],
      [root(), answerWith(createList([1, 2]))],
    ]);
    renderPage(`${view}/15`);
    const alert = await screen.findByRole('alert');
    await findItem('Page 1');
    await flush();
    expect(screen.getAllByRole('alert')).toEqual([alert]);
    expect(alert.textContent).toBe('The resource does not exist.');
    expect(readHeadings()).toEqual(['Site pages']);
    await waitForTitle('Site pages');
    expect(screen.queryByRole('navigation', { name: 'Page forms' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Saved?$/ })).toBeNull();
  },
);

test('a page the user may not edit shows a read-only form', async () => {
  stubRoutes([
    [schemaRequest(15), answerWith(makeReadOnly(contentSchema()))],
    ...pageRoutes({ canEdit: false }),
  ]);
  renderPage('edit/15');
  const input = await findPageName();
  expect(input.value).toBe('About us');
  expect(input.hasAttribute('readonly')).toBe(true);
  expect(screen.queryByRole('button', { name: /^Saved?$/ })).toBeNull();
  expect(readHeadings()).toEqual(['About us']);
  expect(screen.getByRole('link', { name: 'Content' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy();
});
