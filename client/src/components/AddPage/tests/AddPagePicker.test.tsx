import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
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
  getPlace,
  openPicker,
  readLocation,
  renderAdd,
  stubAdd,
} from './addPageHarness';

beforeEach(() => {
  mockSize(20000);
});

afterEach(() => {
  cleanup();
  restoreProperties();
  vi.unstubAllGlobals();
});

const openParents = async () => {
  await userEvent.click(getPlace('Under another page'));
  await openPicker();
  return screen.findByRole('tree', { name: 'Parent page' });
};

test('the parent picker lists a page that the screen made before', async () => {
  await seedPageFiles();
  let ids = [6, 7];
  const answerList = () => json(200, createList(ids));
  stubAdd([
    [
      createRequest(),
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
  renderAdd('add/0', { links: ['/site-pages/add/0'] });
  await findCreate();
  const before = await openParents();
  await within(before).findByRole('treeitem', { name: 'Page 6' });
  expect(within(before).queryByRole('treeitem', { name: 'Page 40' })).toBeNull();
  await userEvent.click(getPlace('Top level'));
  await userEvent.click(await findCreate());
  await waitFor(() => expect(readLocation()).toBe('/site-pages/edit/40'));
  await userEvent.click(screen.getByRole('link', { name: '/site-pages/add/0' }));
  await findCreate();
  const after = await openParents();
  expect(await within(after).findByRole('treeitem', { name: 'Page 40' })).toBeTruthy();
});
