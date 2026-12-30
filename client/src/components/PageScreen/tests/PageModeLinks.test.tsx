import { cleanup, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  findItem,
  getItem,
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { flush } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { getTree, stubRoutes } from '../../PageTree/tests/pageTreeHarness';
import { queryGuardText, renderRouted } from './pageLeaveHarness';
import { findPageName, pageRoutes, seedPageFiles } from './pageScreenHarness';

beforeEach(async () => {
  mockSize(20000);
  await seedPageFiles();
});

afterEach(() => {
  cleanup();
  restoreProperties();
  vi.unstubAllGlobals();
});

/** An edited content form whose mode changed after the router read the URL */
const editThenSplit = async () => {
  stubRoutes(pageRoutes());
  await renderRouted('edit', { hasToasts: false });
  await userEvent.type(await findPageName(), ' typed');
  await userEvent.click(screen.getByRole('button', { name: 'Split' }));
};

const expectStillEdited = async () => {
  await flush();
  expect(queryGuardText()).toBeNull();
  expect((await findPageName()).value).toBe('About us typed');
};

test('the link of the open form asks nothing after a change of mode', async () => {
  await editThenSplit();
  const forms = screen.getByRole('navigation', { name: 'Page forms' });
  await userEvent.click(within(forms).getByRole('link', { name: 'Content' }));
  await expectStillEdited();
});

test('the tree item of the open content form asks nothing after a change of mode', async () => {
  await editThenSplit();
  await findItem('Page 15');
  await userEvent.click(within(getItem('Page 15')).getByText('Page 15'));
  await expectStillEdited();
});

test('a link to the other form changes the form and leaves the tree in place', async () => {
  stubRoutes(pageRoutes());
  await renderRouted('edit', { hasToasts: false });
  await findItem('Page 15');
  const tree = getTree();
  const forms = screen.getByRole('navigation', { name: 'Page forms' });
  await userEvent.click(within(forms).getByRole('link', { name: 'Settings' }));
  await screen.findByRole('checkbox', { name: 'Show in menus?' });
  expect(getTree()).toBe(tree);
  expect(screen.queryByRole('textbox', { name: 'Page name' })).toBeNull();
  const settings = within(screen.getByRole('navigation', { name: 'Page forms' })).getByRole(
    'link',
    {
      name: 'Settings',
    },
  );
  expect(settings.getAttribute('aria-current')).toBe('page');
  expect(queryGuardText()).toBeNull();
});
