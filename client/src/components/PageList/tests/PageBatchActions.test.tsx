import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { findItem } from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import ToastsContainer from '../../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import type { BatchOperationResult } from '../../../../../../admin/client/src/contract/types';
import { flush } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { P, readAlerts, renderAdd } from '../../AddPage/tests/addPageHarness';
import { answerDialog, refuse } from '../../PageScreen/tests/pageActionsHarness';
import { answerWith, root, type Request, type Route } from '../../PageTree/tests/pageTreeHarness';
import {
  findTitle,
  getRow,
  getTable,
  inParent,
  readListReads,
  rows,
  setUpListTests,
  stubList,
} from './pageListHarness';

setUpListTests();

type Operation = 'publish' | 'unpublish' | 'archive';
type Row = Parameters<typeof rows>[0][number];

const ARCHIVE = 'Unpublish and archive';
const NONE_APPLY = 'This action applies to none of the selected pages.';
const TWO_PAGES: Row[] = [
  { id: 1, title: 'News' },
  { id: 2, title: 'Blog' },
];

const batchRequest = (operation: Operation): Request => ({
  method: 'POST',
  path: `${P}:${operation}`,
  query: {},
});

/** The recorded answer with other IDs: archive removes its pages, the others return them */
const answerBatch = (
  operation: Operation,
  ids: number[],
  errors: BatchOperationResult['errors'] = [],
) => {
  const recorded = readFixture<BatchOperationResult>('batch-operation-result.pages');
  const [template] = recorded.items;
  const isArchive = operation === 'archive';
  return answerWith({
    ...recorded,
    items: isArchive ? [] : ids.map((ID) => ({ ...template, ID })),
    removed: isArchive ? ids : [],
    errors,
  });
};

const batchRoute = (operation: Operation, ids: number[]): Route => [
  batchRequest(operation),
  answerBatch(operation, ids),
];

/** Renders the list at the root and waits for one read each of the list and the tree */
const renderList = async (items: Row[], routes: Route[] = []) => {
  const requests = stubList([...routes, [inParent(0), rows(items)]]);
  renderAdd('list/0', { extra: <ToastsContainer /> });
  await findTitle(items[0].title);
  await findItem('Page 1');
  return requests;
};

const readTreeReads = (requests: Request[]) =>
  requests.filter((request) => request.path === P && request.query.limit === '100');

const readPosts = (requests: Request[]) => requests.filter(({ method }) => method === 'POST');

const getBox = (name: string) =>
  within(getTable()).getByRole<HTMLInputElement>('checkbox', { name });

const readChecked = () =>
  within(getTable())
    .getAllByRole<HTMLInputElement>('checkbox')
    .filter((box) => box.checked);

const getAction = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });

const check = async (...titles: string[]) => {
  for (const title of titles) {
    await userEvent.click(await screen.findByRole('checkbox', { name: title }));
  }
};

const clickAction = async (name: string) => userEvent.click(getAction(name));

// A toast is an alert that holds a second alert, so only the inner one counts
const readNotices = () =>
  screen
    .queryAllByRole('alert')
    .filter((alert) => alert.querySelector('[role="alert"]') === null)
    .map((alert) => alert.textContent);

const expectNotice = async (text: string) => {
  await waitFor(() => expect(readNotices()).toEqual([text]));
};

test('the list has the three batch actions, disabled while no row is checked', async () => {
  await renderList(TWO_PAGES);
  const readButtons = () =>
    screen.getAllByRole<HTMLButtonElement>('button', {
      name: /^(Publish|Unpublish|Unpublish and archive)$/,
    });
  await screen.findByRole('button', { name: 'Publish' });
  expect(readButtons().map((button) => button.textContent)).toEqual([
    'Publish',
    'Unpublish',
    ARCHIVE,
  ]);
  expect(readButtons().map((button) => button.disabled)).toEqual([true, true, true]);
  await check('News');
  expect(readButtons().map((button) => button.disabled)).toEqual([false, false, false]);
});

test.each<{
  label: string;
  operation: Operation;
  ids: number[];
  lines: string[];
  confirmClass: string;
}>([
  {
    label: 'Publish',
    operation: 'publish',
    ids: [1, 2, 3, 5, 6],
    lines: [
      'You have 6 page(s) selected.',
      'Do you really want to publish?',
      '1 of them do not allow this action and are left out.',
    ],
    confirmClass: 'btn-primary',
  },
  {
    label: 'Unpublish',
    operation: 'unpublish',
    ids: [1, 3, 4, 6],
    lines: [
      'You have 6 page(s) selected.',
      'Do you really want to unpublish',
      '2 of them do not allow this action and are left out.',
    ],
    confirmClass: 'btn-primary',
  },
  {
    label: ARCHIVE,
    operation: 'archive',
    ids: [1, 2, 3, 4, 5],
    lines: [
      'You have 6 page(s) selected.',
      'Are you sure you want to archive these pages?',
      'These pages and all of their children pages will be unpublished and sent to the archive.',
      '1 of them do not allow this action and are left out.',
    ],
    confirmClass: 'btn-danger',
  },
])(
  '$label sends only the pages it may change, and its question counts them',
  async ({ label, operation, ids, lines, confirmClass }) => {
    const requests = await renderList(
      [
        { id: 1, title: 'News' },
        { id: 2, title: 'Blog', status: 'draft' },
        { id: 3, title: 'Shop', status: 'modified' },
        { id: 4, title: 'Team', can: { publish: false } },
        { id: 5, title: 'Jobs', can: { unpublish: false } },
        { id: 6, title: 'Help', can: { archive: false } },
        { id: 7, title: 'Left' },
      ],
      [batchRoute(operation, ids)],
    );
    await check('Help', 'Jobs', 'Team', 'Shop', 'Blog', 'News');
    await clickAction(label);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: label })).toBeTruthy();
    const question = dialog.textContent;
    const confirm = within(dialog).getByRole('button', { name: label });
    expect(confirm.classList.contains(confirmClass)).toBe(true);
    await userEvent.click(confirm);
    await waitFor(() => expect(readPosts(requests)).toHaveLength(1));
    await flush();
    expect(readPosts(requests)).toEqual([{ ...batchRequest(operation), body: { ids } }]);
    for (const line of lines) {
      expect(question).toContain(line);
    }
  },
);

test.each(['Publish', 'Unpublish', ARCHIVE])(
  'Cancel on "%s" sends nothing and keeps the rows checked',
  async (label) => {
    const requests = await renderList(TWO_PAGES);
    await check('News', 'Blog');
    await clickAction(label);
    await answerDialog('Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await flush();
    expect(readPosts(requests)).toEqual([]);
    expect(readListReads(requests)).toHaveLength(1);
    expect(readTreeReads(requests)).toEqual([root()]);
    expect([getBox('News').checked, getBox('Blog').checked]).toEqual([true, true]);
    expect(readAlerts()).toEqual([]);
  },
);

test.each<{ name: string; label: string; row: Row }>([
  {
    name: 'Publish without the permission',
    label: 'Publish',
    row: { id: 1, title: 'News', can: { publish: false } },
  },
  {
    name: 'Unpublish without the permission',
    label: 'Unpublish',
    row: { id: 1, title: 'News', can: { unpublish: false } },
  },
  {
    name: 'Unpublish of a draft',
    label: 'Unpublish',
    row: { id: 1, title: 'News', status: 'draft', can: { unpublish: true } },
  },
  {
    name: 'Archive without the permission',
    label: ARCHIVE,
    row: { id: 1, title: 'News', can: { archive: false } },
  },
])('$name says that it applies to no page and sends nothing', async ({ label, row }) => {
  const requests = await renderList([row]);
  await check('News');
  await clickAction(label);
  await expectNotice(NONE_APPLY);
  await flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(readPosts(requests)).toEqual([]);
  expect(readListReads(requests)).toHaveLength(1);
  expect(readTreeReads(requests)).toEqual([root()]);
  expect(getBox('News').checked).toBe(true);
});

test.each<{ label: string; operation: Operation; notice: string }>([
  { label: 'Publish', operation: 'publish', notice: 'Published 2 page(s).' },
  { label: 'Unpublish', operation: 'unpublish', notice: 'Unpublished 2 page(s).' },
  { label: ARCHIVE, operation: 'archive', notice: 'Archived 2 page(s).' },
])(
  '"$label" says how many pages it changed when all of them changed',
  async ({ label, operation, notice }) => {
    await renderList(TWO_PAGES, [batchRoute(operation, [1, 2])]);
    await check('News', 'Blog');
    await clickAction(label);
    await answerDialog(label);
    await expectNotice(notice);
  },
);

test.each<{ name: string; answer: Route[1]; notice: string }>([
  {
    name: 'one page fails',
    answer: answerWith(readFixture('batch-operation-result.pages')),
    notice: 'Published 1 page(s). Blog: You cannot run this action.',
  },
  {
    name: 'every page fails',
    answer: answerBatch(
      'publish',
      [],
      [
        { type: 'error', code: 'operation_failed', value: 'The action failed.', id: 2 },
        { type: 'error', code: 'forbidden', value: 'You cannot run this action.', id: 1 },
      ],
    ),
    notice: 'Published 0 page(s). Blog: The action failed. News: You cannot run this action.',
  },
])('the notice names each page that failed when $name', async ({ answer, notice }) => {
  const requests = await renderList(TWO_PAGES, [[batchRequest('publish'), answer]]);
  await check('News', 'Blog');
  await clickAction('Publish');
  await answerDialog('Publish');
  await expectNotice(notice);
  await waitFor(() => expect(readListReads(requests)).toHaveLength(2));
  await flush();
  expect(readListReads(requests)).toHaveLength(2);
  expect(readTreeReads(requests)).toEqual([root(), root()]);
  expect(readChecked()).toEqual([]);
});

test('after an action the list and the tree are read again and nothing is checked', async () => {
  let isArchived = false;
  const all: Row[] = [...TWO_PAGES, { id: 3, title: 'Shop' }];
  const answer = answerBatch('archive', [1, 2]);
  const requests = stubList([
    [
      batchRequest('archive'),
      () => {
        isArchived = true;
        return answer();
      },
    ],
    [inParent(0), () => rows(isArchived ? all.slice(2) : all)()],
  ]);
  renderAdd('list/0', { extra: <ToastsContainer /> });
  await findTitle('News');
  await findItem('Page 1');
  await check('News', 'Blog');
  await clickAction(ARCHIVE);
  await answerDialog(ARCHIVE);
  await waitFor(() => expect(within(getTable()).queryByRole('link', { name: 'News' })).toBeNull());
  await flush();
  expect(within(getTable()).getByRole('link', { name: 'Shop' })).toBeTruthy();
  expect(within(getTable()).queryByRole('link', { name: 'Blog' })).toBeNull();
  expect(readListReads(requests)).toHaveLength(2);
  expect(readTreeReads(requests)).toEqual([root(), root()]);
  expect(readChecked()).toEqual([]);
  expect(getAction(ARCHIVE).disabled).toBe(true);
});

test('an action uses the rows as they were last read', async () => {
  let isPublished = false;
  const publish = answerBatch('publish', [8]);
  const requests = stubList([
    [
      batchRequest('publish'),
      () => {
        isPublished = true;
        return publish();
      },
    ],
    batchRoute('unpublish', [8]),
    [
      inParent(0),
      () => rows([{ id: 8, title: 'Offer', status: isPublished ? 'published' : 'draft' }])(),
    ],
  ]);
  renderAdd('list/0', { extra: <ToastsContainer /> });
  await findTitle('Offer');
  await findItem('Page 1');
  await check('Offer');
  await clickAction('Publish');
  await answerDialog('Publish');
  await waitFor(() => {
    expect(within(getRow('Offer')).queryByText('Draft')).toBeNull();
    expect(getBox('Offer').checked).toBe(false);
  });
  await check('Offer');
  await clickAction('Unpublish');
  await answerDialog('Unpublish');
  await waitFor(() => expect(readPosts(requests)).toHaveLength(2));
  await flush();
  expect(readPosts(requests)).toEqual([
    { ...batchRequest('publish'), body: { ids: [8] } },
    { ...batchRequest('unpublish'), body: { ids: [8] } },
  ]);
});

test('a refused request shows its message and keeps the rows checked', async () => {
  const requests = await renderList(TWO_PAGES, [
    [batchRequest('publish'), refuse(422, 'validation_failed', 'The batch was refused.', 'ids')],
  ]);
  await check('News', 'Blog');
  await clickAction('Publish');
  await answerDialog('Publish');
  await expectNotice('The batch was refused.');
  await flush();
  expect(readPosts(requests)).toHaveLength(1);
  expect(readListReads(requests)).toHaveLength(1);
  expect(readTreeReads(requests)).toEqual([root()]);
  expect([getBox('News').checked, getBox('Blog').checked]).toEqual([true, true]);
  expect(getAction('Publish').disabled).toBe(false);
});
