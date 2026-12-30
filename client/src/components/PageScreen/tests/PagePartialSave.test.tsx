import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  findItem,
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  createSettingsState,
  formPatch,
  listTitled,
  refuse,
  renderActions,
  serveState,
  stubServer,
} from './pageActionsHarness';
import { seedPageFiles } from './pageScreenHarness';

let documentLang = '';

beforeEach(async () => {
  mockSize(20000);
  documentLang = document.documentElement.lang;
  document.documentElement.lang = 'en';
  await seedPageFiles();
});

afterEach(() => {
  cleanup();
  restoreProperties();
  vi.unstubAllGlobals();
  document.documentElement.lang = documentLang;
});

const REDIRECTOR = 'SilverStripe\\CMS\\Model\\RedirectorPage';
const REFUSAL = 'This type is not allowed here.';

const readPatchBodies = () =>
  vi
    .mocked(fetch)
    .mock.calls.filter(([, init]) => init?.method === 'PATCH')
    .map(([, init]) => JSON.parse(typeof init?.body === 'string' ? init.body : '') as unknown);

test('the page tree is read again after a save that stops part of the way', async () => {
  const server = serveState('draft');
  let calls = 0;
  stubServer(server, [
    [
      formPatch('settings'),
      () => {
        calls += 1;
        if (calls > 1) {
          return refuse(422, 'value_not_allowed', REFUSAL, 'ClassName')();
        }
        server.settings = { ...createSettingsState('draft'), ShowInMenus: false };
        server.tree = listTitled('Hidden page');
        return json(200, server.settings);
      },
    ],
  ]);
  await renderActions('settings');
  await findItem('Page 15');
  await userEvent.click(screen.getByRole('checkbox', { name: 'Show in menus?' }));
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Page type' }), REDIRECTOR);
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(readPatchBodies()).toHaveLength(2));
  expect(readPatchBodies()).toEqual([{ ShowInMenus: false }, { ClassName: REDIRECTOR }]);
  expect(await screen.findByText(REFUSAL)).toBeTruthy();
  expect(await findItem('Hidden page')).toBeTruthy();
  expect(screen.queryByText('Saved')).toBeNull();
});
