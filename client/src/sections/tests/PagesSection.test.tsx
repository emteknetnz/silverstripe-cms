import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiRootContext } from '../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import {
  createList,
  findItem,
  mockSize,
  restoreProperties,
} from '../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { ToastsProvider } from '../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import { readFixture } from '../../../../../admin/client/src/contract/tests/readFixture';
import { flush } from '../../../../../admin/client/src/esm/tests/shellHarness';
import { DirtyRegistryProvider } from '../../../../../admin/client/src/lib/form/dirty';
import {
  API_ROOT,
  contentSchema,
  createSettings,
  schemaRequest,
  seedPageFiles,
  settingsRequest,
  settingsSchema,
  settingsSchemaRequest,
} from '../../components/PageScreen/tests/pageScreenHarness';
import {
  SECTION_PATH,
  answerWith,
  createPageRecord,
  readCurrentItems,
  record,
  renderInRouter,
  root,
  stubRoutes,
} from '../../components/PageTree/tests/pageTreeHarness';
import PagesSection from '../PagesSection';

beforeEach(() => {
  mockSize(20000);
  document.title = '';
});

afterEach(() => {
  cleanup();
  restoreProperties();
  vi.unstubAllGlobals();
});

const resources = [{ name: 'pages', title: 'Pages', singular: 'Page', module: 'cms' }];

// The title is not "Pages", so that a fixed heading fails.
const section = {
  code: 'SilverStripe-CMS-Controllers-CMSMain',
  title: 'Site pages',
  url: '/admin/pages/',
  type: 'placeholder' as const,
  resources,
};

const stubSection = () =>
  stubRoutes([
    [record(15), answerWith(createPageRecord(15))],
    [
      { method: 'GET', path: `${record(15).path}/types`, query: {} },
      answerWith(readFixture('type-list.pages-root')),
    ],
    [schemaRequest(15), answerWith(contentSchema())],
    [settingsRequest(15), answerWith(createSettings())],
    [settingsSchemaRequest(15), answerWith(settingsSchema())],
    [root(), answerWith(createList([15]))],
    [root({ at: '15' }), answerWith(createList([15]))],
  ]);

const renderSection = (view: string | null, id: string | null) =>
  renderInRouter(
    <ApiRootContext.Provider value={API_ROOT}>
      <ToastsProvider>
        <DirtyRegistryProvider>
          <PagesSection
            section={section}
            resources={resources}
            sectionPath={SECTION_PATH}
            view={view}
            id={id}
          />
        </DirtyRegistryProvider>
      </ToastsProvider>
    </ApiRootContext.Provider>,
  );

const HINT = 'Choose a page in the tree to edit it.';
const NOT_YET = 'This section is not available yet.';
const NOT_FOUND = 'This page could not be found.';

const expectSectionHeading = async () => {
  const headings = screen.getAllByRole('heading', { level: 1 });
  expect(headings.map((heading) => heading.textContent)).toEqual(['Site pages']);
  await waitFor(() => expect(document.title).toBe('Site pages'));
};

test.each([
  { view: null, id: null, text: HINT },
  { view: 'history', id: '15', text: NOT_YET },
])(
  'the right side of view $view and id $id shows its text under the section title',
  async ({ view, id, text }) => {
    stubSection();
    renderSection(view, id);
    await findItem('Page 15');
    await expectSectionHeading();
    expect(
      [HINT, NOT_YET, NOT_FOUND].filter((message) => screen.queryByText(message) !== null),
    ).toEqual([text]);
    expect(screen.getByRole('tree', { name: 'Page tree' })).toBeTruthy();
  },
);

test.each([{ view: 'edit' }, { view: 'settings' }, { view: 'history' }])(
  'the Pages section gives the tree the open page on the $view screen',
  async ({ view }) => {
    await seedPageFiles();
    const requests = stubSection();
    renderSection(view, '15');
    const item = await findItem('Page 15');
    await flush();
    expect(screen.getByRole('tree', { name: 'Page tree' }).contains(item)).toBe(true);
    expect(requests[0]).toEqual(record(15));
    expect(item.getAttribute('aria-current')).toBe('true');
  },
);

test.each([
  { view: null, id: null },
  { view: 'edit', id: null },
  { view: 'add', id: '15' },
  { view: 'edit', id: '0' },
  { view: 'edit', id: '-15' },
  { view: 'edit', id: '1.5' },
  { view: 'edit', id: '15abc' },
  { view: 'edit', id: 'new' },
])(
  'the Pages section gives the tree no open page for view $view and id $id',
  async ({ view, id }) => {
    const requests = stubSection();
    renderSection(view, id);
    const item = await findItem('Page 15');
    await flush();
    expect(screen.getByRole('tree', { name: 'Page tree' }).contains(item)).toBe(true);
    // The add screen also reads the parent page and its types
    const read =
      view === 'add' ? requests.filter((request) => request.path === root().path) : requests;
    expect(read).toEqual([root()]);
    expect(readCurrentItems()).toEqual([]);
  },
);

test.each([
  { view: 'edit', id: null },
  { view: 'edit', id: '0' },
  { view: 'edit', id: '-15' },
  { view: 'edit', id: '1.5' },
  { view: 'edit', id: '15abc' },
  { view: 'settings', id: 'new' },
  { view: 'settings', id: null },
  { view: 'history', id: '0' },
  { view: 'history', id: null },
  { view: 'nonsense', id: '15' },
])('view $view and id $id shows the not-found message and reads no page', async ({ view, id }) => {
  const requests = stubSection();
  renderSection(view, id);
  await findItem('Page 15');
  await flush();
  expect(screen.getByText(NOT_FOUND)).toBeTruthy();
  expect(screen.queryByText(NOT_YET)).toBeNull();
  await expectSectionHeading();
  expect(requests).toEqual([root()]);
});
