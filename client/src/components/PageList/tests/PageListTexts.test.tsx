import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { expect, test } from 'vitest';
import { ListGrid } from '../../../../../../admin/client/src/containers/AdminShell/grid/ListGrid';
import { bodyRows } from '../../../../../../admin/client/src/containers/AdminShell/grid/tests/listToolbarHarness';
import {
  answer,
  answerKey,
  stubApi,
} from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import {
  findItem,
  renderWithQueryClient,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import ToastsContainer from '../../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import type { PagedList } from '../../../../../../admin/client/src/contract/types';
import {
  API_URL,
  RECORDS,
  ROOT,
  addressOf,
  flush,
} from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { configureApi } from '../../../../../../admin/client/src/lib/api/api';
import { renderAdd } from '../../AddPage/tests/addPageHarness';
import { findTitle, inParent, rows, setUpListTests, stubList } from './pageListHarness';

setUpListTests();

type Row = Parameters<typeof rows>[0][number];
type GridProps = ComponentProps<typeof ListGrid>;

const ARCHIVE = 'Unpublish and archive';
const NONE_CAN = { publish: false, unpublish: false, archive: false };

/** Renders the list at the root and waits for one read each of the list and the tree */
const renderList = async (items: Row[]) => {
  const requests = stubList([[inParent(0), rows(items)]]);
  renderAdd('list/0', { extra: <ToastsContainer /> });
  await findTitle(items[0].title);
  await findItem('Page 1');
  return requests;
};

const check = async (...titles: string[]) => {
  for (const title of titles) {
    await userEvent.click(await screen.findByRole('checkbox', { name: title }));
  }
};

const clickAction = async (name: string) => userEvent.click(screen.getByRole('button', { name }));

/** The lines of the question in the open dialog, an empty line as an empty string */
const readQuestion = async () => {
  const body = (await screen.findByRole('dialog')).querySelector('.modal-body');
  if (body === null) {
    throw new Error('The dialog has no body');
  }
  return body.innerHTML.split('<br>');
};

test.each<{ name: string; label: string; shop: Row['can']; lines: string[] }>([
  {
    name: 'Publish, one left out',
    label: 'Publish',
    shop: undefined,
    lines: [
      'You have 4 page(s) selected.',
      '',
      'Do you really want to publish?',
      '',
      '1 of them do not allow this action and are left out.',
    ],
  },
  {
    name: 'Publish, two left out',
    label: 'Publish',
    shop: NONE_CAN,
    lines: [
      'You have 4 page(s) selected.',
      '',
      'Do you really want to publish?',
      '',
      '2 of them do not allow this action and are left out.',
    ],
  },
  {
    name: 'Unpublish, one left out',
    label: 'Unpublish',
    shop: undefined,
    lines: [
      'You have 4 page(s) selected.',
      '',
      'Do you really want to unpublish',
      '',
      '1 of them do not allow this action and are left out.',
    ],
  },
  {
    name: 'Unpublish and archive, one left out',
    label: ARCHIVE,
    shop: undefined,
    lines: [
      'You have 4 page(s) selected.',
      '',
      'Are you sure you want to archive these pages?',
      '',
      'These pages and all of their children pages will be unpublished and sent to the archive.',
      '',
      '1 of them do not allow this action and are left out.',
    ],
  },
])('the batch question counts every checked row: $name', async ({ label, shop, lines }) => {
  await renderList([
    { id: 1, title: 'News' },
    { id: 2, title: 'Blog' },
    { id: 3, title: 'Shop', can: shop },
    { id: 4, title: 'Team', can: NONE_CAN },
    { id: 5, title: 'Left' },
  ]);
  await check('News', 'Blog', 'Shop', 'Team');
  await clickAction(label);
  expect(await readQuestion()).toEqual(lines);
});

test('the batch question has no line on rows left out when the action takes all', async () => {
  await renderList([
    { id: 1, title: 'News' },
    { id: 2, title: 'Blog' },
    { id: 3, title: 'Left', can: NONE_CAN },
  ]);
  await check('News', 'Blog');
  await clickAction('Publish');
  expect(await readQuestion()).toEqual([
    'You have 2 page(s) selected.',
    '',
    'Do you really want to publish?',
  ]);
});

test('a batch action that takes no checked row asks nothing and sends nothing', async () => {
  const requests = await renderList([
    { id: 1, title: 'News', can: { publish: false } },
    { id: 2, title: 'Blog', can: { publish: false } },
  ]);
  await check('News', 'Blog');
  await clickAction('Publish');
  expect(
    await screen.findByText('This action applies to none of the selected pages.'),
  ).toBeTruthy();
  await flush();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(requests.filter(({ method }) => method === 'POST')).toEqual([]);
});

test('the page list shows no unsupported marker', async () => {
  await renderList([{ id: 1, title: 'News' }]);
  expect(await screen.findByRole('button', { name: 'Export to CSV' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Print' })).toBeTruthy();
  const toolbar = document.querySelector<HTMLElement>('.list-screen__toolbar');
  if (toolbar === null) {
    throw new Error('The list has no toolbar');
  }
  expect(within(toolbar).getByRole('button', { name: 'Search' })).toBeTruthy();
  await flush();
  expect(document.querySelectorAll('.unsupported-field')).toHaveLength(0);
  expect(screen.queryByText(/is not supported yet/)).toBeNull();
});

const readMarkers = () =>
  [...document.querySelectorAll('.unsupported-field')].map((marker) => marker.textContent?.trim());

test('a list grid shows its markers unless the host turns them off', async () => {
  const listUrl = addressOf(RECORDS);
  const entry = ROOT.modules.admin.resources[RECORDS];
  const props: GridProps = {
    title: 'Records',
    listUrl,
    columns: entry.columns,
    editPath: '/fields-test/records',
    resource: 'admin/fields-records',
    list: { ...entry, extensions: [], versioned: true },
  };
  configureApi({ apiUrl: API_URL, csrfToken: ROOT.csrfToken, baseUrl: ROOT.config.baseUrl });
  stubApi({
    [answerKey('GET', listUrl)]: answer(readFixture<PagedList>('paged-list.fields-records')),
  });
  const tree = (next: Partial<GridProps>) => (
    <MemoryRouter
      initialEntries={['/fields-test/records']}
      future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
    >
      <ListGrid {...props} {...next} />
    </MemoryRouter>
  );
  const view = renderWithQueryClient(tree({}));
  await waitFor(() => expect(bodyRows()).toHaveLength(2));
  const markers = ['Archive is not supported yet', 'Import is not supported yet'];
  expect(readMarkers()).toEqual(markers);
  view.rerender(tree({ hasUnsupportedMarkers: false }));
  expect(readMarkers()).toEqual([]);
  expect(screen.getByRole('button', { name: 'Export to CSV' })).toBeTruthy();
  view.rerender(tree({ hasUnsupportedMarkers: true }));
  expect(readMarkers()).toEqual(markers);
});
