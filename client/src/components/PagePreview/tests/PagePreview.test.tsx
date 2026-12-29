import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import {
  createList,
  drag,
  findItem,
  getItem,
  MIDDLE,
  mockProperty,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  ADDRESS,
  findFrame,
  getModeButton,
  openSection,
  pressed,
  queryFrame,
  queryModeGroup,
  readMode,
  readPressed,
  servePreview,
  setUpModeTests,
  waitForNewFrame,
  withPreview,
} from '../../../sections/tests/pagesModeHarness';
import {
  answerDialog,
  createState,
  formPatch,
  getButton,
  makeDirty,
  openPanel,
  operationRequest,
  refuse,
  stubServer,
  type View,
} from '../../PageScreen/tests/pageActionsHarness';
import { findPageName } from '../../PageScreen/tests/pageScreenHarness';
import { move, record } from '../../PageTree/tests/pageTreeHarness';

setUpModeTests();

const openSplit = async (view: View = 'edit') => {
  openSection(`/${view}/15?mode=split`);
  return findFrame();
};

test('split shows the saved draft in a frame beside the form', async () => {
  stubServer(servePreview('modified'));
  const frame = await openSplit();
  expect(screen.queryAllByTitle('Page preview')).toHaveLength(1);
  expect(frame.getAttribute('src')).toBe(ADDRESS);
  expect(await findPageName()).toBeTruthy();
  expect(readPressed()).toEqual(pressed('Split'));
});

test.each([
  { name: 'no parameter', query: '' },
  { name: 'mode edit', query: '?mode=edit' },
  { name: 'an unknown mode', query: '?mode=nonsense' },
])('the form has no frame beside it with $name', async ({ query }) => {
  stubServer(servePreview('modified'));
  openSection(`/edit/15${query}`);
  await findPageName();
  expect(queryFrame()).toBeNull();
  expect(readPressed()).toEqual(pressed('Edit'));
  if (query === '') {
    expect(window.location.search).toBe('');
  }
});

test('preview shows the frame and hides the form, which stays', async () => {
  stubServer(servePreview('modified'));
  openSection('/edit/15?mode=preview');
  const frame = await findFrame();
  expect(await screen.findByRole('textbox', { name: 'Page name', hidden: true })).toBeTruthy();
  expect(frame.getAttribute('src')).toBe(ADDRESS);
  expect(screen.queryByRole('textbox', { name: 'Page name' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'More options' })).toBeNull();
  expect(screen.getByRole('heading', { level: 1, name: 'About us' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy();
  expect(readPressed()).toEqual(pressed('Preview'));
});

test.each<{ view: View }>([{ view: 'edit' }, { view: 'settings' }])(
  'a save of the $view form loads the frame again',
  async ({ view }) => {
    const server = servePreview('modified');
    stubServer(server, [
      [
        formPatch(view),
        () => {
          if (view === 'edit') {
            server.content = withPreview(
              createState('modified', { title: 'About them', token: '"p2"' }),
              ADDRESS,
            );
            return json(200, server.content);
          }
          // The content record stays as it was, so the next read of the page answers the same
          server.settings = {
            ...server.settings,
            ShowInMenus: false,
            meta: { ...server.settings.meta, etag: '"p2"' },
          };
          return json(200, server.settings);
        },
      ],
    ]);
    const frame = await openSplit(view);
    if (view === 'edit') {
      await findPageName();
    } else {
      await screen.findByRole('checkbox', { name: 'Show in menus?' });
    }
    await makeDirty(view);
    expect(queryFrame()).toBe(frame);
    const { length } = window.history;

    await userEvent.click(getButton('Save'));

    await waitForNewFrame(frame, ADDRESS);
    expect(readMode()).toBe('split');
    expect(window.history.length).toBe(length);
  },
);

test.each([{ operation: 'publish' as const }, { operation: 'unpublish' as const }])(
  'the action $operation loads the frame again',
  async ({ operation }) => {
    const server = servePreview('modified');
    stubServer(server, [
      [
        operationRequest(operation),
        () => {
          server.content = withPreview(
            createState(operation === 'publish' ? 'published' : 'draft'),
            ADDRESS,
          );
          return json(200, server.content);
        },
      ],
    ]);
    const frame = await openSplit();
    await findPageName();

    if (operation === 'publish') {
      await userEvent.click(getButton('Publish'));
    } else {
      await makeDirty('edit');
      await openPanel();
      await userEvent.click(getButton('Unpublish'));
      await answerDialog('Unpublish');
    }

    await waitForNewFrame(frame, ADDRESS);
    if (operation === 'unpublish') {
      expect((await findPageName()).value).toBe('About them');
    }
  },
);

test('a refused save does not load the frame again', async () => {
  stubServer(servePreview('modified'), [
    [formPatch('edit'), refuse(422, 'invalid', 'The title is refused.', 'Title')],
  ]);
  const frame = await openSplit();
  await makeDirty('edit');

  await userEvent.click(getButton('Save'));

  await screen.findByText('The title is refused.');
  await flush();
  expect(queryFrame()).toBe(frame);
});

test('a reload of the tree that leaves the page unchanged keeps the frame', async () => {
  mockProperty('getBoundingClientRect', {
    value: () => ({ top: 0, left: 0, width: 800, height: 100, right: 800, bottom: 100 }),
  });
  const server = servePreview('modified');
  server.tree = createList([15, 16, 17]);
  const requests = stubServer(server, [
    [move(17), refuse(403, 'forbidden', 'You cannot move this page.')],
  ]);
  const countPageReads = () =>
    requests.filter(
      ({ method, path, query }) =>
        method === 'GET' && path === record(15).path && Object.keys(query).length === 0,
    ).length;
  const frame = await openSplit();
  await findItem('Page 17');
  await findPageName();
  await flush();
  const reads = countPageReads();

  await drag(getItem('Page 17'), getItem('Page 16'), MIDDLE);

  await screen.findByText('You cannot move this page.');
  await waitFor(() => expect(countPageReads()).toBeGreaterThan(reads));
  await flush();
  expect(queryFrame()).toBe(frame);
});

test('split, preview and the other form of the page share the frame', async () => {
  stubServer(servePreview('modified'));
  const frame = await openSplit();
  await findPageName();

  await userEvent.click(getModeButton('Preview'));
  expect(queryFrame()).toBe(frame);
  await userEvent.click(getModeButton('Split'));
  expect(queryFrame()).toBe(frame);
  await userEvent.click(
    within(screen.getByRole('navigation', { name: 'Page forms' })).getByRole('link', {
      name: 'Settings',
    }),
  );
  await screen.findByRole('checkbox', { name: 'Show in menus?' });
  expect(queryFrame()).toBe(frame);
});

test('a new preview address shows in a new frame', async () => {
  const address = 'http://localhost/about-them?stage=Stage&CMSPreview=1';
  const server = servePreview('modified');
  stubServer(server, [
    [
      formPatch('edit'),
      () => {
        server.content = withPreview(
          createState('modified', { title: 'About them', token: '"p2"' }),
          address,
        );
        return json(200, server.content);
      },
    ],
  ]);
  const frame = await openSplit();
  await makeDirty('edit');

  await userEvent.click(getButton('Save'));

  await waitForNewFrame(frame, address);
});

test.each([
  { name: 'no view', path: '?mode=split', text: 'Choose a page in the tree to edit it.' },
  {
    name: 'the history view',
    path: '/history/15?mode=split',
    text: 'This section is not available yet.',
  },
  { name: 'a page that cannot be read', path: '/edit/15?mode=split', text: 'Not found.' },
])('there is no preview with $name', async ({ path, text }) => {
  stubServer(
    servePreview('modified'),
    text === 'Not found.' ? [[record(15), refuse(404, 'not_found', 'Not found.')]] : [],
  );
  openSection(path);
  await screen.findByText(text);
  await flush();
  expect(queryFrame()).toBeNull();
  expect(queryModeGroup()).toBeNull();
});
