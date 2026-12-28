import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  createList,
  findItem,
  mockSize,
  restoreProperties,
} from '../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { flush } from '../../../../../admin/client/src/esm/tests/shellHarness';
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

beforeEach(() => mockSize(20000));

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
    [root(), answerWith(createList([15]))],
    [root({ at: '15' }), answerWith(createList([15]))],
  ]);

const renderSection = (view: string | null, id: string | null) =>
  renderInRouter(
    <PagesSection
      section={section}
      resources={resources}
      sectionPath={SECTION_PATH}
      view={view}
      id={id}
    />,
  );

test.each([
  { name: "the section's first screen", view: null, id: null },
  { name: 'an open page', view: 'edit', id: '15' },
])('the Pages section shows its title and that it is not available on $name', ({ view, id }) => {
  stubSection();
  renderSection(view, id);
  const headings = screen.getAllByRole('heading', { level: 1 });
  expect(headings).toHaveLength(1);
  expect(headings[0].textContent).toBe('Site pages');
  expect(screen.getByText('This section is not available yet.')).toBeTruthy();
});

test.each([{ view: 'edit' }, { view: 'settings' }, { view: 'history' }])(
  'the Pages section gives the tree the open page on the $view screen',
  async ({ view }) => {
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
    expect(requests).toEqual([root()]);
    expect(readCurrentItems()).toEqual([]);
  },
);
