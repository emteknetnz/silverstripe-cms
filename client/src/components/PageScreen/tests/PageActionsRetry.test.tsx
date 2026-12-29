import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  answerDialog,
  createState,
  findMoreOptions,
  getButton,
  openPanel,
  operationRequest,
  refuse,
  renderActions,
  serveState,
  stubServer,
} from './pageActionsHarness';
import { seedPageFiles } from './pageScreenHarness';

beforeEach(async () => {
  mockSize(20000);
  await seedPageFiles();
});

afterEach(() => {
  cleanup();
  restoreProperties();
  vi.unstubAllGlobals();
});

const REFUSAL = 'The operation was refused.';

test.each([
  { name: 'publish' as const, label: 'Publish', state: 'draft' as const },
  { name: 'unpublish' as const, label: 'Unpublish', state: 'published' as const },
])('a $name that succeeds after a refusal clears its message', async ({ name, label, state }) => {
  let attempts = 0;
  stubServer(serveState(state), [
    [
      operationRequest(name),
      () => {
        attempts += 1;
        return attempts === 1
          ? refuse(403, 'forbidden', REFUSAL)()
          : json(200, createState('published'));
      },
    ],
  ]);
  await renderActions();
  await findMoreOptions();
  const send = async () => {
    if (name === 'unpublish') {
      await openPanel();
      await userEvent.click(getButton(label));
      await answerDialog(label);
    } else {
      await userEvent.click(getButton(label));
    }
  };
  await send();
  await screen.findByText(REFUSAL);
  await flush();
  await send();
  await screen.findByText(/^(Unp|P)ublished Landing page/);
  expect(screen.queryByText(REFUSAL)).toBeNull();
});
