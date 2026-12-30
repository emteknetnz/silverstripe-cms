import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  createDeferred,
  createList,
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  contentSchema,
  createPage,
  schemaRequest,
  seedPageFiles,
} from '../../PageScreen/tests/pageScreenHarness';
import { answerWith, record, root } from '../../PageTree/tests/pageTreeHarness';
import {
  createRequest,
  findCreate,
  getName,
  readLocation,
  refusal,
  renderAdd,
  stubAdd,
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

const pageRoutes: Parameters<typeof stubAdd>[0] = [
  [record(40), answerWith(createPage({ id: 40, title: 'Fresh' }))],
  [schemaRequest(40), answerWith(contentSchema('Fresh'))],
  [root({ at: '40' }), answerWith(createList([6, 7, 40]))],
];

test('Page name is read-only while the create runs, and keeps the focus', async () => {
  await seedPageFiles();
  const created = createDeferred<Response>();
  const requests = stubAdd([[createRequest(), () => created.promise], ...pageRoutes]);
  const posts = () => requests.filter((request) => request.method === 'POST');
  renderAdd('add/0');
  await findCreate();
  expect(getName().readOnly).toBe(false);
  await userEvent.click(getName());
  await userEvent.keyboard('Fresh{Enter}');
  await waitFor(() => expect(posts()).toHaveLength(1));
  await userEvent.keyboard(' more');
  expect(getName().readOnly).toBe(true);
  expect(getName().disabled).toBe(false);
  expect(document.activeElement).toBe(getName());
  expect(getName().value).toBe('Fresh');
  expect(posts()[0].body).toEqual({ ClassName: 'Page', Title: 'Fresh' });
  created.resolve(json(201, createPage({ id: 40, title: 'Fresh' })));
  await waitFor(() => expect(readLocation()).toBe('/site-pages/edit/40'));
  expect(posts()).toHaveLength(1);
});

test('after a refusal the page name can be changed, and the retry sends it', async () => {
  const first = createDeferred<Response>();
  const second = createDeferred<Response>();
  let count = 0;
  const requests = stubAdd([
    [createRequest(), () => (count++ === 0 ? first.promise : second.promise)],
  ]);
  const posts = () => requests.filter((request) => request.method === 'POST');
  renderAdd('add/0');
  await findCreate();
  await userEvent.click(getName());
  await userEvent.keyboard('Fresh{Enter}');
  await waitFor(() => expect(posts()).toHaveLength(1));
  await userEvent.keyboard(' lost');
  first.resolve(
    json(422, refusal({ code: 'validation_failed', value: 'Title is taken', field: 'Title' })),
  );
  await screen.findByRole('alert');
  expect(getName().value).toBe('Fresh');
  expect(getName().readOnly).toBe(false);
  expect(document.activeElement).toBe(getName());
  await userEvent.keyboard(' again');
  await userEvent.click(await findCreate());
  await waitFor(() => expect(posts()).toHaveLength(2));
  expect(posts()[1].body).toEqual({ ClassName: 'Page', Title: 'Fresh again' });
  expect(getName().readOnly).toBe(true);
});
