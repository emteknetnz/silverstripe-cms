import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import {
  createList,
  findItem,
  getItem,
} from '../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import {
  answerDialog,
  makeDirty,
  readWrites,
  stubServer,
} from '../../components/PageScreen/tests/pageActionsHarness';
import { expectGuardDialog } from '../../components/PageScreen/tests/pageLeaveHarness';
import {
  findHeading,
  findPageName,
  readLinks,
} from '../../components/PageScreen/tests/pageScreenHarness';
import { findTitle, inParent, rows } from '../../components/PageList/tests/pageListHarness';
import {
  answerWith,
  children,
  root,
  stubRoutes,
} from '../../components/PageTree/tests/pageTreeHarness';
import {
  ADDRESS,
  OTHER_ADDRESS,
  SECTION,
  findFrame,
  getModeButton,
  openSection,
  pressed,
  previewRoutes,
  queryFrame,
  queryModeGroup,
  readMode,
  readPressed,
  renderSection,
  servePreview,
  setUpModeTests,
} from './pagesModeHarness';

setUpModeTests();

const stubTwoPages = () => {
  const list = answerWith(createList([15, 16]));
  stubRoutes([
    [root({ at: '15' }), list],
    [root({ at: '16' }), list],
    [root(), list],
    ...previewRoutes(ADDRESS),
    ...previewRoutes(OTHER_ADDRESS, { id: 16, title: 'Contact us' }),
  ]);
};

const openOtherPage = async () => {
  await findItem('Page 16');
  await userEvent.click(getItem('Page 16'));
  await findHeading('Contact us');
};

test('a toggle writes the mode to the URL and adds no history entry', async () => {
  stubServer(servePreview('modified'));
  openSection('/edit/15?tab=Root_Main');
  await findPageName();
  const { length } = window.history;
  const state: unknown = window.history.state;

  const toggle = async (name: 'Edit' | 'Split' | 'Preview', mode: string | null) => {
    await userEvent.click(getModeButton(name));
    expect(readMode()).toBe(mode);
    expect(window.location.pathname).toBe(`${SECTION}/edit/15`);
    expect(new URLSearchParams(window.location.search).get('tab')).toBe('Root_Main');
    expect(window.history.length).toBe(length);
    expect(window.history.state).toEqual(state);
    expect(readPressed()).toEqual(pressed(name));
    expect(queryFrame() === null).toBe(mode === null);
  };

  await toggle('Split', 'split');
  await toggle('Preview', 'preview');
  await toggle('Edit', null);
});

test('the mode is there after a reload', async () => {
  stubServer(servePreview('modified'));
  const first = openSection('/edit/15');
  await findPageName();
  await userEvent.click(getModeButton('Split'));
  first.unmount();
  first.router.dispose();

  renderSection();

  await findFrame();
  expect(readPressed()).toEqual(pressed('Split'));
});

test('a toggle on an edited form keeps the typed value and asks nothing', async () => {
  const server = servePreview('modified');
  server.tree = createList([15, 16]);
  const requests = stubServer(server);
  openSection('/edit/15');
  await findItem('Page 16');
  await makeDirty('edit');

  for (const name of ['Split', 'Preview', 'Split']) {
    await userEvent.click(getModeButton(name));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.getByRole<HTMLInputElement>('textbox', { name: 'Page name', hidden: true }).value,
    ).toBe('About them');
  }

  expect(readWrites(requests)).toEqual([]);
  await userEvent.click(getItem('Page 16'));
  await expectGuardDialog();
  await answerDialog('Stay');
});

test('the links carry the mode, and follow a toggle', async () => {
  stubRoutes([
    [root({ at: '6' }), answerWith(createList([6], { parents: [6] }))],
    [children(6, { at: '15' }), answerWith(createList([15]))],
    ...previewRoutes(ADDRESS, { ancestors: [{ ID: 6, Title: 'Services' }] }),
  ]);
  openSection('/edit/15?mode=split');
  await findFrame();
  await findPageName();
  const expectLinks = (query: string) => {
    expect(readLinks('Breadcrumb')).toEqual([
      ['Site pages', SECTION],
      ['Services', `${SECTION}/edit/6${query}`],
    ]);
    expect(readLinks('Page forms').map(([, href]) => href)).toEqual(
      ['edit', 'settings', 'history'].map((view) => `${SECTION}/${view}/15${query}`),
    );
  };

  expectLinks('?mode=split');
  await userEvent.click(getModeButton('Edit'));
  expectLinks('');
});

test('another page keeps the mode and shows its own address', async () => {
  stubTwoPages();
  openSection('/edit/15?mode=split');
  const frame = await findFrame();

  await openOtherPage();

  await waitFor(() => {
    expect(screen.queryAllByTitle('Page preview')).toHaveLength(1);
    expect(queryFrame()?.getAttribute('src')).toBe(OTHER_ADDRESS);
  });
  expect(queryFrame() === frame).toBe(false);
  expect(window.location.pathname).toBe(`${SECTION}/edit/16`);
  expect(readMode()).toBe('split');
});

test('a page opened from the list view shows in the mode, and its URL names it', async () => {
  stubServer(servePreview('modified'), [[inParent(0), rows([{ id: 15, title: 'About us' }])]]);
  openSection('/edit/15?mode=split');
  await findFrame();
  await userEvent.click(screen.getByRole('link', { name: 'List View' }));
  const title = await findTitle('About us');
  expect(queryFrame()).toBeNull();
  expect(queryModeGroup()).toBeNull();

  await userEvent.click(title);

  await findPageName();
  expect((await findFrame()).getAttribute('src')).toBe(ADDRESS);
  await waitFor(() => expect(readMode()).toBe('split'));
  expect(window.location.pathname).toBe(`${SECTION}/edit/15`);
});

test('Back keeps the current mode and corrects the URL', async () => {
  stubTwoPages();
  openSection('/edit/15?mode=split');
  await findFrame();
  await openOtherPage();
  await userEvent.click(getModeButton('Edit'));

  act(() => {
    window.history.back();
  });

  await findHeading('About us');
  expect(queryFrame()).toBeNull();
  expect(readPressed()).toEqual(pressed('Edit'));
  expect(window.location.pathname).toBe(`${SECTION}/edit/15`);
  await waitFor(() => expect(readMode()).toBeNull());
});
