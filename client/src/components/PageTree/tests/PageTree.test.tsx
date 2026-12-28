import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation, useMatch } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  createDeferred,
  createList,
  findItem,
  getItem,
  mockSize,
  readInvalidPagingErrors,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import PageTree from '../PageTree';
import {
  SECTION_PATH,
  answerWith,
  children,
  createPageRecord,
  getTree,
  readCurrentItems,
  record,
  renderInRouter,
  root,
  stubRoutes,
} from './pageTreeHarness';

beforeEach(() => mockSize(20000));

afterEach(() => {
  cleanup();
  restoreProperties();
  vi.unstubAllGlobals();
});

// A constant, because lint bans a literal in `aria-label`
const LOCATION = 'Location';

const Host = () => {
  const match = useMatch('/site-pages/edit/:id');
  const location = useLocation();
  return (
    <>
      <output aria-label={LOCATION}>{location.pathname}</output>
      <PageTree sectionPath={SECTION_PATH} activeId={match ? Number(match.params.id) : null} />
    </>
  );
};

const renderPageTree = (path?: string) => renderInRouter(<Host />, path);

const readLocation = () => screen.getByRole('status', { name: LOCATION }).textContent;

test('PageTree with no open page reads the root once and reads no page', async () => {
  const requests = stubRoutes([[root(), answerWith(createList([1, 2]))]]);
  renderPageTree();
  await findItem('Page 1');
  await flush();
  expect(getTree()).toBeTruthy();
  expect(getItem('Page 1')).toBeTruthy();
  expect(getItem('Page 2')).toBeTruthy();
  expect(readCurrentItems()).toEqual([]);
  expect(requests).toEqual([root()]);
});

test('PageTree reads no list before the ancestors are known, then opens to the page', async () => {
  const pageRead = createDeferred<Response>();
  const requests = stubRoutes([
    [record(15), () => pageRead.promise],
    [root({ at: '6' }), answerWith(createList([6], { parents: [6] }))],
    [children(6, { at: '14' }), answerWith(createList([14], { parents: [14] }))],
    [children(14, { at: '15' }), answerWith(createList([15]))],
  ]);
  renderPageTree('/site/admin/site-pages/edit/15');
  await flush();
  expect(requests).toEqual([record(15)]);
  expect(screen.queryAllByRole('treeitem')).toEqual([]);
  pageRead.resolve(
    json(
      200,
      createPageRecord(15, [
        { ID: 6, Title: 'Page 6' },
        { ID: 14, Title: 'Page 14' },
      ]),
    ),
  );
  const current = await findItem('Page 15');
  await flush();
  expect(getItem('Page 6').getAttribute('aria-expanded')).toBe('true');
  expect(getItem('Page 14').getAttribute('aria-expanded')).toBe('true');
  expect(current.getAttribute('aria-current')).toBe('true');
  expect(current.getAttribute('aria-level')).toBe('3');
  expect(readCurrentItems()).toEqual([current]);
  expect(requests[0]).toEqual(record(15));
  expect(requests.slice(1)).toHaveLength(3);
  expect(requests.slice(1)).toEqual(
    expect.arrayContaining([
      root({ at: '6' }),
      children(6, { at: '14' }),
      children(14, { at: '15' }),
    ]),
  );
});

test('PageTree opens the clicked page and stays mounted with its open branches', async () => {
  const pageRead = createDeferred<Response>();
  const requests = stubRoutes([
    [root(), answerWith(createList([1, 2], { parents: [1] }))],
    [children(1), answerWith(createList([11]))],
    [record(2), () => pageRead.promise],
  ]);
  renderPageTree();
  await findItem('Page 1');
  await userEvent.click(screen.getByRole('button', { name: 'Expand Page 1' }));
  await findItem('Page 11');
  const tree = getTree();
  await userEvent.click(getItem('Page 2'));
  await flush();
  expect(readLocation()).toBe('/site-pages/edit/2');
  expect(getTree()).toBe(tree);
  expect(getItem('Page 11')).toBeTruthy();
  pageRead.resolve(json(200, createPageRecord(2)));
  await waitFor(() => expect(getItem('Page 2').getAttribute('aria-current')).toBe('true'));
  await flush();
  expect(getTree()).toBe(tree);
  expect(getItem('Page 11')).toBeTruthy();
  expect(getItem('Page 1').getAttribute('aria-expanded')).toBe('true');
  expect(requests).toEqual([root(), children(1), record(2)]);
});

test('PageTree shows the tree when the open page cannot be read', async () => {
  const requests = stubRoutes([
    [record(15), answerWith(readFixture('error.fields-row-delete-not-found'), 404)],
    [root(), answerWith(createList([1, 2]))],
    [root({ at: '15' }), answerWith({ status: 'error', errors: readInvalidPagingErrors() }, 400)],
  ]);
  renderPageTree('/site/admin/site-pages/edit/15');
  await findItem('Page 1');
  expect(getTree().contains(getItem('Page 1'))).toBe(true);
  expect(getTree().contains(getItem('Page 2'))).toBe(true);
  expect(requests.filter((request) => request.path.endsWith('/15'))).toEqual([record(15)]);
  expect(requests[0]).toEqual(record(15));
});
