import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  createDeferred,
  createList,
  drag,
  findItem,
  getItem,
  LOWER,
  MIDDLE,
  mockProperty,
  mockSize,
  restoreProperties,
  UPPER,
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
  move,
  readCurrentItems,
  record,
  renderInRouter,
  root,
  stubRoutes,
} from './pageTreeHarness';
import type { Request, Route } from './pageTreeHarness';

beforeEach(() => {
  mockSize(20000);
  mockProperty('getBoundingClientRect', {
    value: () => ({ top: 0, left: 0, width: 800, height: 100, right: 800, bottom: 100 }),
  });
});

afterEach(() => {
  cleanup();
  restoreProperties();
  vi.unstubAllGlobals();
});

const renderPageTree = (activeId: number | null) =>
  renderInRouter(<PageTree sectionPath={SECTION_PATH} activeId={activeId} />);

const dragPage = (from: number, to: number, clientY: number) =>
  drag(getItem(`Page ${from}`), getItem(`Page ${to}`), clientY);

const expectOrder = (ids: number[]) => {
  expect(within(getTree()).getAllByRole('treeitem')).toEqual(
    ids.map((id) => getItem(`Page ${id}`)),
  );
};

/** The reads run at the same time, so their order is free */
const expectReads = (requests: Request[], expected: Request[]) => {
  expect(requests).toHaveLength(expected.length);
  expect(requests).toEqual(expect.arrayContaining(expected));
};

const PAGE_6 = { ID: 6, Title: 'Page 6' };
const PAGE_14 = { ID: 14, Title: 'Page 14' };

/** The reads that open the tree to page 15, below pages 6 and 14 */
const openedRoutes = (): Route[] => [
  [root({ at: '6' }), answerWith(createList([6, 7], { parents: [6] }))],
  [children(6, { at: '14' }), answerWith(createList([14], { parents: [14] }))],
  [children(14, { at: '15' }), answerWith(createList([15, 16]))],
];

test('a drop sends the move, then every open branch is read again without `at`', async () => {
  const moveWrite = createDeferred<Response>();
  let isMoved = false;
  const requests = stubRoutes([
    ...openedRoutes(),
    [record(15), () => json(200, createPageRecord(15, isMoved ? [] : [PAGE_6, PAGE_14]))],
    [move(15), () => moveWrite.promise],
    [root(), answerWith(createList([6, 7, 15], { parents: [6] }))],
    [children(6), answerWith(createList([14], { parents: [14] }))],
    [children(14), answerWith(createList([16]))],
  ]);
  renderPageTree(15);
  await findItem('Page 15');
  await flush();
  const start = requests.length;

  await dragPage(15, 7, LOWER);
  await flush();
  expect(requests.slice(start)).toEqual([{ ...move(15), body: { ParentID: 0, After: 7 } }]);
  isMoved = true;
  moveWrite.resolve(json(200, createPageRecord(15)));

  await waitFor(() => expectOrder([6, 14, 16, 7, 15]));
  await flush();
  expectReads(requests.slice(start + 1), [record(15), root(), children(6), children(14)]);
  expect(getItem('Page 15').getAttribute('aria-level')).toBe('1');
  expect(readCurrentItems()).toEqual([getItem('Page 15')]);
  expect(screen.queryByRole('alert')).toBeNull();
});

test('a move inside a page with no children gives that page its expand button', async () => {
  let isMoved = false;
  const answerList = (before: unknown, after: unknown) => () => json(200, isMoved ? after : before);
  const requests = stubRoutes([
    [root(), answerWith(createList([1, 2], { parents: [1, 2] }))],
    [children(1), answerList(createList([11]), createList([11], { parents: [11] }))],
    [children(2), answerList(createList([21, 22]), createList([22]))],
    [
      move(21),
      () => {
        isMoved = true;
        return json(200, createPageRecord(21));
      },
    ],
  ]);
  renderPageTree(null);
  await findItem('Page 1');
  await userEvent.click(screen.getByRole('button', { name: 'Expand Page 1' }));
  await findItem('Page 11');
  await userEvent.click(screen.getByRole('button', { name: 'Expand Page 2' }));
  await findItem('Page 21');
  expect(screen.queryByRole('button', { name: 'Expand Page 11' })).toBeNull();
  const start = requests.length;

  await dragPage(21, 11, MIDDLE);

  await screen.findByRole('button', { name: 'Expand Page 11' });
  await flush();
  expect(requests[start]).toEqual({ ...move(21), body: { ParentID: 11, After: 0 } });
  expectReads(requests.slice(start + 1), [root(), children(1), children(2)]);
  expectOrder([1, 11, 2, 22]);
});

test("a refused move shows the API's message and keeps the tree, until the next move", async () => {
  const refusal = readFixture<{ errors: { value: string }[] }>('error.pages-move-refused');
  const moveWrite = createDeferred<Response>();
  let isMoved = false;
  const requests = stubRoutes([
    [root(), () => json(200, createList(isMoved ? [3, 1, 2] : [1, 2, 3]))],
    [move(1), answerWith(refusal, 422)],
    [move(3), () => moveWrite.promise],
  ]);
  renderPageTree(null);
  await findItem('Page 1');
  const tree = getTree();
  const refusedStart = requests.length;

  await dragPage(1, 3, LOWER);

  await screen.findByRole('alert');
  await flush();
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByRole('alert').textContent).toBe(refusal.errors[0].value);
  expect(requests.slice(refusedStart)).toEqual([
    { ...move(1), body: { ParentID: 0, After: 3 } },
    root(),
  ]);
  expect(getTree()).toBe(tree);
  expectOrder([1, 2, 3]);
  const acceptedStart = requests.length;

  await dragPage(3, 1, UPPER);
  await flush();
  expect(requests.slice(acceptedStart)).toEqual([{ ...move(3), body: { ParentID: 0, After: 0 } }]);
  expect(screen.queryByRole('alert')).toBeNull();
  isMoved = true;
  moveWrite.resolve(json(200, createPageRecord(3)));

  await waitFor(() => expectOrder([3, 1, 2]));
  await flush();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('the message of a refused move shows before the branches are read again', async () => {
  const refusal = readFixture<{ errors: { value: string }[] }>('error.pages-move-refused');
  const reread = createDeferred<Response>();
  let isRefused = false;
  stubRoutes([
    [root(), () => (isRefused ? reread.promise : json(200, createList([1, 2, 3])))],
    [
      move(1),
      () => {
        isRefused = true;
        return json(422, refusal);
      },
    ],
  ]);
  renderPageTree(null);
  await findItem('Page 1');

  await dragPage(1, 3, LOWER);

  expect((await screen.findByRole('alert')).textContent).toBe(refusal.errors[0].value);
  reread.resolve(json(200, createList([1, 2, 3])));
  await flush();
  expectOrder([1, 2, 3]);
});

test('the tree opens to the active page at its new place', async () => {
  let isMoved = false;
  const requests = stubRoutes([
    ...openedRoutes(),
    [
      record(15),
      () =>
        json(200, createPageRecord(15, isMoved ? [{ ID: 7, Title: 'Page 7' }] : [PAGE_6, PAGE_14])),
    ],
    [
      move(15),
      () => {
        isMoved = true;
        return json(200, createPageRecord(15));
      },
    ],
    [root(), answerWith(createList([6, 7], { parents: [6, 7] }))],
    [children(6), answerWith(createList([14], { parents: [14] }))],
    [children(14), answerWith(createList([16]))],
    [children(7, { at: '15' }), answerWith(createList([15]))],
  ]);
  renderPageTree(15);
  await findItem('Page 15');
  await flush();
  const start = requests.length;

  await dragPage(15, 7, MIDDLE);

  await waitFor(() => expectOrder([6, 14, 16, 7, 15]));
  await flush();
  expect(requests[start]).toEqual({ ...move(15), body: { ParentID: 7, After: 0 } });
  expectReads(requests.slice(start + 1), [
    record(15),
    root(),
    children(6),
    children(14),
    children(7, { at: '15' }),
  ]);
  expect(getItem('Page 15').getAttribute('aria-level')).toBe('2');
  expect(readCurrentItems()).toEqual([getItem('Page 15')]);
});
