import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { makeListProbe } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import {
  createDeferred,
  createList,
  findItem,
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  contentSchema,
  createPage,
  readHeadings,
  schemaRequest,
  seedPageFiles,
} from '../../PageScreen/tests/pageScreenHarness';
import { answerWith, readCurrentItems, record, root } from '../../PageTree/tests/pageTreeHarness';
import {
  CHILD_NAMES,
  CHILD_TYPES,
  NONE_ALLOWED,
  NO_TYPES,
  P,
  ROOT_NAMES,
  ROOT_TYPES,
  choosePage,
  createRequest,
  findCreate,
  findType,
  getLocationGroup,
  getName,
  getPlace,
  getType,
  openPicker,
  queryCreate,
  readAlerts,
  readLocation,
  readTypePositions,
  refusal,
  renderAdd,
  stubAdd,
  typesRequest,
} from './addPageHarness';

beforeEach(() => {
  mockSize(20000);
  document.title = '';
});

afterEach(() => {
  cleanup();
  restoreProperties();
  vi.unstubAllGlobals();
});

const REDIRECTOR = 'SilverStripe\\CMS\\Model\\RedirectorPage';

test('add/0 shows the heading, the location, the page types and the name', async () => {
  const requests = stubAdd();
  renderAdd('add/0');
  await findType('Page');
  await findItem('Page 6');
  expect(readHeadings()).toEqual(['Add page']);
  await waitFor(() => expect(document.title).toBe('Add page - Site pages'));
  expect(getPlace('Top level').checked).toBe(true);
  expect(getPlace('Under another page').checked).toBe(false);
  expect(screen.queryByRole('button', { name: 'Choose: Parent page' })).toBeNull();
  expect(readTypePositions(ROOT_NAMES)).toEqual({ count: 4, positions: [0, 1, 2, 3] });
  expect(ROOT_NAMES.map((name) => getType(name).checked)).toEqual([true, false, false, false]);
  expect(
    screen.getByRole('radio', { name: 'Page', description: 'Generic content page' }),
  ).toBeTruthy();
  expect(getName().value).toBe('');
  expect(queryCreate()).not.toBeNull();
  expect(screen.getByRole('link', { name: 'Cancel' }).getAttribute('href')).toBe(
    '/site/admin/site-pages',
  );
  expect(readCurrentItems()).toEqual([]);
  expect(requests.filter((request) => request.path === `${P}/types`)).toEqual([typesRequest()]);
  expect(requests.map((request) => request.path)).not.toContain(`${P}/0`);
  expect(requests.map((request) => request.path)).not.toContain(`${P}/0/types`);
});

test('add/6 shows page 6 as the parent, with the types it allows', async () => {
  const requests = stubAdd();
  renderAdd('add/6');
  await findType('Virtual Page');
  await findItem('Page 6');
  expect(getPlace('Under another page').checked).toBe(true);
  expect(getPlace('Top level').checked).toBe(false);
  expect(screen.getByRole('button', { name: 'Choose: Parent page' })).toBeTruthy();
  expect(await within(getLocationGroup()).findByText('Page 6')).toBeTruthy();
  expect(within(getLocationGroup()).queryByText('#6')).toBeNull();
  expect(readTypePositions(CHILD_NAMES)).toEqual({ count: 2, positions: [0, 1] });
  expect(CHILD_NAMES.map((name) => getType(name).checked)).toEqual([true, false]);
  expect(requests).not.toContainEqual(typesRequest());
  expect(readCurrentItems()).toEqual([]);
});

test.each([
  {
    name: 'a chosen type and a typed name at the top level',
    parentId: 0,
    type: 'Redirector Page',
    typed: 'Fresh',
    body: { ClassName: REDIRECTOR, Title: 'Fresh' },
  },
  {
    name: 'no name at the top level',
    parentId: 0,
    type: null,
    typed: '',
    body: { ClassName: 'Page' },
  },
  {
    name: 'a name of spaces at the top level',
    parentId: 0,
    type: null,
    typed: '   ',
    body: { ClassName: 'Page' },
  },
  {
    name: 'a chosen type and a typed name below page 6',
    parentId: 6,
    type: 'Page',
    typed: 'Fresh',
    body: { ClassName: 'Page', Title: 'Fresh' },
  },
])('Create sends $name and opens the new page', async ({ parentId, type, typed, body }) => {
  await seedPageFiles();
  let ids = [6, 7];
  const answerList = () => json(200, createList(ids));
  const requests = stubAdd([
    [
      createRequest(parentId),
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
  const ListProbe = makeListProbe(['list', P]);
  renderAdd(`add/${parentId}`, { extra: <ListProbe /> });
  await findCreate();
  if (type !== null) {
    await userEvent.click(getType(type));
  }
  if (typed !== '') {
    await userEvent.type(getName(), typed);
  }
  await userEvent.click(await findCreate());
  await waitFor(() => expect(readLocation()).toBe('/site-pages/edit/40'));
  expect(await screen.findByRole('heading', { level: 1, name: 'Fresh' })).toBeTruthy();
  expect(await findItem('Page 40')).toBeTruthy();
  const writes = requests.filter((request) => request.method !== 'GET');
  expect(writes).toEqual([{ ...createRequest(parentId), body }]);
  expect(
    requests
      .slice(requests.indexOf(writes[0]))
      .filter((request) => request.method === 'GET' && request.path === P),
  ).not.toEqual([]);
  await waitFor(() => expect(screen.getByText(/^list reads ([2-9]|\d\d)/)).toBeTruthy());
});

test('choosing Top level replaces the URL and keeps the name and the type', async () => {
  const requests = stubAdd();
  renderAdd('add/6');
  await findType('Virtual Page');
  await userEvent.type(getName(), 'Fresh');
  await userEvent.click(getType('Page'));
  await userEvent.click(getPlace('Top level'));
  await findType('Error Page');
  expect(readLocation()).toBe('/site-pages/add/0');
  expect(getName().value).toBe('Fresh');
  expect(getType('Page').checked).toBe(true);
  expect(requests.filter((request) => request.path === `${P}/types`)).toHaveLength(1);
  expect(screen.queryByRole('dialog')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => expect(readLocation()).toBe('/site-pages'));
});

test('Under another page waits for a page, then its choice replaces the URL', async () => {
  const requests = stubAdd();
  renderAdd('add/0');
  await findCreate();
  await userEvent.type(getName(), 'Fresh');
  await userEvent.click(getPlace('Under another page'));
  await flush();
  expect(readLocation()).toBe('/site-pages/add/0');
  expect(getPlace('Under another page').checked).toBe(true);
  expect(queryCreate()).toBeNull();
  expect(screen.queryByRole('group', { name: 'Choose page type' })).toBeNull();
  expect(screen.queryByText(NONE_ALLOWED)).toBeNull();
  expect(getName().value).toBe('Fresh');
  expect(requests.filter((request) => /\/\d+\/types$/.test(request.path))).toEqual([]);
  await openPicker();
  const tree = await screen.findByRole('tree', { name: 'Parent page' });
  await userEvent.click(await within(tree).findByRole('treeitem', { name: 'Page 6' }));
  await findCreate();
  expect(readLocation()).toBe('/site-pages/add/6');
  expect(requests.filter((request) => request.path === `${P}/6/types`)).toHaveLength(1);
  expect(readTypePositions(CHILD_NAMES)).toEqual({ count: 2, positions: [0, 1] });
  expect(getName().value).toBe('Fresh');
  await userEvent.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => expect(readLocation()).toBe('/site-pages'));
});

test('Top level in the picker is the choice Top level', async () => {
  stubAdd();
  renderAdd('add/6');
  await findType('Virtual Page');
  await openPicker();
  await userEvent.click(screen.getByRole('button', { name: 'Top level' }));
  await waitFor(() => expect(readLocation()).toBe('/site-pages/add/0'));
  expect(getPlace('Top level').checked).toBe(true);
  expect(screen.queryByRole('button', { name: 'Choose: Parent page' })).toBeNull();
});

test('a chosen type that the new place does not offer gives way to the first one', async () => {
  stubAdd();
  renderAdd('add/0');
  await userEvent.click(await findType('Error Page'));
  await choosePage('Page 6');
  await waitFor(() => expect(screen.queryByRole('radio', { name: 'Error Page' })).toBeNull());
  await findCreate();
  expect(getType('Virtual Page').checked).toBe(true);
  expect(getType('Page').checked).toBe(false);
});

test('there is no Create while the types of the new place load', async () => {
  const types = createDeferred<Response>();
  const requests = stubAdd([[typesRequest(6), () => types.promise]]);
  renderAdd('add/0');
  await findCreate();
  await choosePage('Page 6');
  await flush();
  expect(queryCreate()).toBeNull();
  types.resolve(json(200, CHILD_TYPES));
  expect(await findCreate()).toBeTruthy();
  expect(requests.filter((request) => request.path === `${P}/types`)).toHaveLength(1);
  expect(requests.filter((request) => request.path === `${P}/6/types`)).toHaveLength(1);
});

test('a place that offers no type says so and creates nothing', async () => {
  const requests = stubAdd([[typesRequest(6), answerWith(NO_TYPES)]]);
  renderAdd('add/6');
  expect(await screen.findByText(NONE_ALLOWED)).toBeTruthy();
  expect(queryCreate()).toBeNull();
  expect(screen.getAllByRole('radio')).toHaveLength(2);
  const { form } = getName();
  if (form) {
    fireEvent.submit(form);
  }
  await flush();
  expect(requests.filter((request) => request.method !== 'GET')).toEqual([]);
  await userEvent.click(getPlace('Top level'));
  expect(await findCreate()).toBeTruthy();
  expect(screen.queryByText(NONE_ALLOWED)).toBeNull();
});

test('types that cannot be read show the message of the API once', async () => {
  const notFound = readFixture<{ errors: { value: string }[] }>(
    'error.fields-row-delete-not-found',
  );
  stubAdd([
    [typesRequest(6), answerWith(notFound, 404)],
    [record(6), answerWith(notFound, 404)],
  ]);
  renderAdd('add/6');
  await screen.findByRole('alert');
  await flush();
  expect(readAlerts()).toEqual([notFound.errors[0].value]);
  expect(queryCreate()).toBeNull();
  expect(screen.queryByText(NONE_ALLOWED)).toBeNull();
  await userEvent.click(getPlace('Top level'));
  expect(await findCreate()).toBeTruthy();
  expect(readAlerts()).toEqual([]);
});

test.each([
  {
    name: 'a 422 with a field error and a general one',
    status: 422,
    errors: [
      { code: 'validation_failed', value: 'Title is taken', field: 'Title' },
      { code: 'validation_failed', value: 'The page is not complete' },
    ],
  },
  {
    name: 'a 403',
    status: 403,
    errors: [{ code: 'forbidden', value: 'You may not add this page' }],
  },
])('$name shows its messages and keeps the choices', async ({ status, errors }) => {
  const second = createDeferred<Response>();
  let attempts = 0;
  stubAdd([
    [
      createRequest(),
      () => {
        attempts += 1;
        return attempts === 1 ? json(status, refusal(...errors)) : second.promise;
      },
    ],
  ]);
  renderAdd('add/0');
  await userEvent.click(await findType('Error Page'));
  await userEvent.type(getName(), 'Fresh');
  await userEvent.click(await findCreate());
  await screen.findAllByRole('alert');
  errors.forEach(({ value }) => {
    expect(
      readAlerts().some((text) => text?.includes(value)),
      value,
    ).toBe(true);
  });
  expect(readLocation()).toBe('/site-pages/add/0');
  expect(getType('Error Page').checked).toBe(true);
  expect(getName().value).toBe('Fresh');
  await userEvent.click(await findCreate());
  await waitFor(() => expect(readAlerts()).toEqual([]));
  expect(attempts).toBe(2);
});

test('a change of the location clears the refusal', async () => {
  const message = 'You may not add this page';
  stubAdd([[createRequest(), answerWith(refusal({ code: 'forbidden', value: message }), 403)]]);
  renderAdd('add/0');
  await userEvent.click(await findCreate());
  expect((await screen.findByRole('alert')).textContent).toContain(message);
  await choosePage('Page 6');
  await waitFor(() => expect(screen.queryByRole('radio', { name: 'Error Page' })).toBeNull());
  await findType('Virtual Page');
  expect(readAlerts()).toEqual([]);
});

test('two clicks before a render create one page', async () => {
  await seedPageFiles();
  const created = createDeferred<Response>();
  const requests = stubAdd([
    [createRequest(), () => created.promise],
    [record(40), answerWith(createPage({ id: 40, title: 'Fresh' }))],
    [schemaRequest(40), answerWith(contentSchema('Fresh'))],
    [root({ at: '40' }), answerWith(createList([6, 7, 40]))],
  ]);
  renderAdd('add/0');
  const create = await findCreate();
  fireEvent.click(create);
  fireEvent.click(create);
  await flush();
  expect(requests.filter((request) => request.method === 'POST')).toHaveLength(1);
  created.resolve(json(201, createPage({ id: 40, title: 'Fresh' })));
  await waitFor(() => expect(readLocation()).toBe('/site-pages/edit/40'));
  expect(requests.filter((request) => request.method === 'POST')).toHaveLength(1);
});

test('the screen follows a URL that changes from outside', async () => {
  const requests = stubAdd([[typesRequest(7), answerWith(ROOT_TYPES)]]);
  renderAdd('add/6', { links: ['/site-pages/add/6', '/site-pages/add/7'] });
  await findType('Virtual Page');
  await userEvent.type(getName(), 'Fresh');
  await userEvent.click(screen.getByRole('link', { name: '/site-pages/add/7' }));
  await findType('Error Page');
  expect(await within(getLocationGroup()).findByText('Page 7')).toBeTruthy();
  expect(within(getLocationGroup()).queryByText('Page 6')).toBeNull();
  expect(readTypePositions(ROOT_NAMES)).toEqual({ count: 4, positions: [0, 1, 2, 3] });
  expect(getName().value).toBe('Fresh');
  expect(requests.filter((request) => request.path === `${P}/7/types`)).toHaveLength(1);
});

test.each([
  { name: 'no ID', path: 'add' },
  { name: 'a word', path: 'add/abc' },
  { name: 'a negative number', path: 'add/-1' },
  { name: 'a fraction', path: 'add/1.5' },
])('an add address with $name is not found', async ({ path }) => {
  const requests = stubAdd();
  renderAdd(path);
  await findItem('Page 6');
  await flush();
  expect(screen.getByText('This page could not be found.')).toBeTruthy();
  expect(screen.queryByText('This section is not available yet.')).toBeNull();
  expect(readHeadings()).toEqual(['Site pages']);
  expect(requests).toEqual([root()]);
});
