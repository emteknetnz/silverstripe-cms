import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  createList,
  drag,
  findItem,
  getItem,
  MIDDLE,
  mockProperty,
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { children, move } from '../../PageTree/tests/pageTreeHarness';
import {
  createSettingsState,
  createState,
  formPatch,
  getButton,
  makeDirty,
  readIfMatch,
  renderActions,
  serveState,
  stubServer,
  type View,
} from './pageActionsHarness';
import {
  schemaRequest,
  seedPageFiles,
  settingsRequest,
  settingsSchemaRequest,
} from './pageScreenHarness';

beforeEach(async () => {
  mockSize(20000);
  mockProperty('getBoundingClientRect', {
    value: () => ({ top: 0, left: 0, width: 800, height: 100, right: 800, bottom: 100 }),
  });
  await seedPageFiles();
});

afterEach(() => {
  cleanup();
  restoreProperties();
  vi.unstubAllGlobals();
});

/** The page 15 beside the page 7. The move puts it in page 7, which gives both forms a new token */
const serveMove = () => {
  const server = serveState('draft');
  server.tree = createList([15, 7]);
  const requests = stubServer(server, [
    [
      move(15),
      () => {
        const ancestors = [{ ID: 7, Title: 'Page 7' }];
        const content = createState('draft', { token: '"p2"' });
        const settings = createSettingsState('draft', { token: '"p2"' });
        server.content = { ...content, meta: { ...content.meta, ancestors } };
        server.settings = { ...settings, ParentID: 7, meta: { ...settings.meta, ancestors } };
        server.contentSchema = { ...server.contentSchema, etag: '"p2"' };
        server.settingsSchema = { ...server.settingsSchema, etag: '"p2"' };
        server.tree = createList([7], { parents: [7] });
        return json(200, server.content);
      },
    ],
    [children(7, { at: '15' }), () => json(200, createList([15]))],
    [children(7), () => json(200, createList([15]))],
    [
      formPatch('settings'),
      () => {
        server.settings = { ...server.settings, ShowInMenus: false };
        return json(200, server.settings);
      },
    ],
  ]);
  return requests;
};

const dragIntoPage7 = async () => {
  await findItem('Page 7');
  await drag(getItem('Page 15'), getItem('Page 7'), MIDDLE);
  await screen.findByRole('link', { name: 'Page 7' });
  await flush();
};

test.each<[View, ReturnType<typeof schemaRequest>]>([
  ['edit', schemaRequest(15)],
  ['settings', settingsSchemaRequest(15)],
])(
  'a clean %s form reads its schema again after its page moved in the tree',
  async (view, read) => {
    const requests = serveMove();
    await renderActions(view);
    const start = requests.length;

    await dragIntoPage7();

    await waitFor(() => expect(requests.slice(start)).toContainEqual(read));
    expect(requests.slice(start).filter(({ path }) => path === read.path)).toHaveLength(1);
  },
);

test('an edited form keeps its edit and saves with the new token after its page moved in the tree', async () => {
  const requests = serveMove();
  await renderActions('settings');
  await makeDirty('settings');
  const box = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Show in menus?' });
  const edited = box.checked;
  const start = requests.length;

  await dragIntoPage7();

  await waitFor(() => expect(requests.slice(start)).toContainEqual(settingsRequest(15)));
  await flush();
  expect(box.checked).toBe(edited);
  expect(requests.slice(start)).not.toContainEqual(settingsSchemaRequest(15));

  await userEvent.click(getButton('Save'));

  await waitFor(() => expect(readIfMatch()).toEqual(['"p2"']));
  // The form is clean now, so it takes what else the move changed, such as the parent in its picker
  await waitFor(() => expect(requests.slice(start)).toContainEqual(settingsSchemaRequest(15)));
});
