import userEvent from '@testing-library/user-event';
import { screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { ModalHost } from '../../../../../../admin/client/src/containers/AdminShell/ModalHost';
import { seedExtension } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import {
  createList,
  findItem,
  LOWER,
  MIDDLE,
  UPPER,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import type { ApiRecord } from '../../../../../../admin/client/src/contract/types';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { children, record, root } from '../../PageTree/tests/pageTreeHarness';
import {
  DISABLED,
  formPatch,
  getButton,
  makeDirty,
  queryButton,
  readIfMatch,
  readState,
  renderActions,
  serveState,
  stubServer,
  type View,
} from './pageActionsHarness';
import {
  createPage,
  findPageName,
  renderPage,
  schemaRequest,
  settingsRequest,
} from './pageScreenHarness';
import ToastsContainer from '../../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import {
  PAGE_7,
  changeRecord,
  changePage,
  changePreviewUrl,
  setPrefix,
  setStoredTitle,
  createHold,
  countOf,
  readHrefs,
  waitForCrumbs,
  dragPage,
  servePages,
  moveRoute,
  listRoutes,
  settle,
  setUpPageFollow,
  link,
  schemaOf,
  expectUsable,
  readPageName,
  typePageName,
  serveReorder,
} from './pageFollowHarness';

setUpPageFollow();

test.each<View>(['edit', 'settings'])(
  'a reorder of a published page makes Publish usable on the %s form',
  async (view) => {
    const { server, move } = serveReorder();
    const requests = stubServer(server, [move]);
    await renderActions(view);
    expect(readState(getButton('Published'))).toEqual(DISABLED);
    const start = requests.length;

    await dragPage(15, 7, LOWER);

    await screen.findByRole('button', { name: 'Publish' });
    await flush();
    expectUsable('Publish');
    expect(queryButton('Published')).toBeNull();
    const sent = requests.slice(start);
    expect(countOf(sent, schemaOf(view))).toBe(1);
    expect(countOf(sent, record(15))).toBe(view === 'edit' ? 2 : 1);
    expect(countOf(sent, settingsRequest(15))).toBe(view === 'edit' ? 0 : 1);
  },
);

test('a reorder with an edit open keeps the edit, and Publish is usable once it is put back', async () => {
  const { server, move } = serveReorder();
  const requests = stubServer(server, [
    move,
    [
      formPatch('edit'),
      () => {
        setStoredTitle(server, 'About them');
        return json(200, {
          ...changeRecord(server.content, { status: 'modified', etag: '"p3"' }),
          Title: 'About them',
        });
      },
    ],
  ]);
  await renderActions();
  await makeDirty('edit');
  const start = requests.length;

  await dragPage(15, 7, LOWER);

  await settle(() => expect(countOf(requests.slice(start), schemaRequest(15))).toBe(1));
  expect(readPageName()).toBe('About them');
  expectUsable('Save');
  await typePageName('About us');
  expect(getButton('Saved')).toBeTruthy();
  expectUsable('Publish');
  expect(queryButton('Published')).toBeNull();
  await typePageName('About them');
  await userEvent.click(getButton('Save'));
  await waitFor(() => expect(readIfMatch()).toEqual(['"p2"']));
  expect(requests.find(({ method }) => method === 'PATCH')?.body).toEqual({ Title: 'About them' });
});

test.each([
  { name: 'a clean form', isEdited: false },
  { name: 'an edit open', isEdited: true },
])('a move of an ancestor changes the link of the URL segment with $name', async ({ isEdited }) => {
  const server = servePages();
  server.content = changeRecord(server.content, { ancestors: [{ ID: 14, Title: 'Page 14' }] });
  server.settings = changeRecord(server.settings, { ancestors: [{ ID: 14, Title: 'Page 14' }] });
  setPrefix(server, 'http://localhost/page-14/');
  let isMoved = false;
  const readTop = () =>
    json(200, isMoved ? createList([7], { parents: [7] }) : createList([14, 7], { parents: [14] }));
  const readSeven = () => json(200, createList([14], { parents: [14] }));
  const readFourteen = () => json(200, createList([15]));
  const requests = stubServer(server, [
    [
      { method: 'POST', path: `${record(14).path}:move`, query: {} },
      () => {
        isMoved = true;
        changePage(server, { ancestors: [PAGE_7, { ID: 14, Title: 'Page 14' }] });
        server.content = changePreviewUrl(server.content, link('page-7/page-14/'));
        server.settings = changePreviewUrl(server.settings, link('page-7/page-14/'));
        setPrefix(server, 'http://localhost/page-7/page-14/');
        return json(200, createPage({ id: 14, title: 'Page 14' }));
      },
    ],
    [root(), readTop],
    [root({ at: '14' }), readTop],
    [root({ at: '7' }), readTop],
    [children(7), readSeven],
    [children(7, { at: '14' }), readSeven],
    [children(14), readFourteen],
    [children(14, { at: '15' }), readFourteen],
  ]);
  await renderActions();
  await waitFor(() => expect(readHrefs()).toContain(link('page-14/')));
  if (isEdited) {
    await makeDirty('edit');
  }
  const start = requests.length;

  await dragPage(14, 7, MIDDLE);

  await settle(() => expect(readHrefs()).toContain(link('page-7/page-14/')));
  expect(readHrefs()).not.toContain(link('page-14/'));
  expect(readPageName()).toBe(isEdited ? 'About them' : 'About us');
  expect(countOf(requests.slice(start), schemaRequest(15))).toBe(1);
});

test.each<{ name: string; meta: (source: ApiRecord) => Partial<ApiRecord['meta']>; reads: number }>(
  [
    { name: 'the status', meta: () => ({ status: 'modified' }), reads: 1 },
    {
      name: 'the live version',
      meta: ({ meta }) => ({
        versioned: { ...meta.versioned!, liveVersion: meta.versioned!.liveVersion! + 1 },
      }),
      reads: 1,
    },
    {
      name: 'the preview address',
      meta: ({ meta }) => ({
        page: { ...meta.page!, previewUrl: 'http://localhost/other?stage=Stage&CMSPreview=1' },
      }),
      reads: 1,
    },
    {
      name: 'only the time of the last save',
      meta: ({ meta }) => ({
        versioned: { ...meta.versioned!, lastEdited: '2026-04-01 10:00:00' },
      }),
      reads: 0,
    },
  ],
)('a shared answer that changes $name makes the form read $reads times', async (row) => {
  const server = servePages([15, 7, 8]);
  const requests = stubServer(server, [
    moveRoute(server, 8, () => {
      server.content = changeRecord(server.content, row.meta(server.content));
      server.tree = createList([8, 15, 7]);
    }),
  ]);
  await renderActions();
  const start = requests.length;

  await dragPage(8, 15, UPPER);

  await settle(() => expect(countOf(requests.slice(start), record(15))).toBeGreaterThan(0));
  expect(countOf(requests.slice(start), schemaRequest(15))).toBe(row.reads);
});

test.each([
  {
    name: 'to another parent',
    clientY: MIDDLE,
    ancestors: [{ ID: 8, Title: 'Page 8' }],
    path: 'page-8/',
    parents: [8],
    under: 8,
  },
  {
    name: 'back to where it was',
    clientY: LOWER,
    ancestors: [],
    path: '',
    parents: [],
    under: null,
  },
])('two moves in a row, the second $name, show the place of the second', async (row) => {
  const server = servePages([15, 7, 8]);
  setPrefix(server, 'http://localhost/');
  const startPreview = server.content.meta.page!.previewUrl;
  let moves = 0;
  const hold = createHold(schemaRequest(15), () => server.contentSchema);
  const place = (ancestors: { ID: number; Title: string }[], path: string, previewUrl: string) => {
    changePage(server, { ancestors }, `"p${moves + 1}"`);
    server.content = changePreviewUrl(server.content, previewUrl);
    server.settings = changePreviewUrl(server.settings, previewUrl);
    setPrefix(server, `http://localhost/${path}`);
  };
  const requests = stubServer(server, [
    moveRoute(server, 15, () => {
      moves += 1;
      if (moves === 1) {
        hold.arm();
        place([PAGE_7], 'page-7/', link('page-7/'));
        server.tree = createList([7, 8], { parents: [7] });
      } else if (row.under === null) {
        place(row.ancestors, row.path, startPreview);
        server.tree = createList([7, 8, 15]);
      } else {
        place(row.ancestors, row.path, link(row.path));
        server.tree = createList([7, 8], { parents: row.parents });
      }
    }),
    hold.route,
    ...listRoutes(server, (id) => {
      const parent = moves === 1 ? 7 : row.under;
      return moves > 0 && id === parent ? [15] : [];
    }),
  ]);
  await renderActions();
  const start = requests.length;

  await dragPage(15, 7, MIDDLE);
  await waitFor(() => expect(hold.isSent()).toBe(true));
  await waitForCrumbs('Page 7');
  await flush();
  await dragPage(15, 8, row.clientY);
  await waitForCrumbs(...row.ancestors.map(({ Title }) => Title));
  await flush();
  hold.release();
  await flush();

  await waitFor(() => expect(readHrefs()).toContain(link(row.path)));
  await flush();
  expect(readHrefs()).toContain(link(row.path));
  expect(readHrefs().filter((href) => href.startsWith('http://localhost/page-7/'))).toEqual([]);
  expect(countOf(requests.slice(start), schemaRequest(15))).toBeLessThanOrEqual(2);
});

test.each([
  { name: 'text typed during the save', typed: ' again' },
  { name: 'nothing typed during the save', typed: '' },
])('a move while a save runs is followed, with $name', async ({ typed }) => {
  const url = '/page-follow-place-ext.js';
  await seedExtension(url, {
    updatePageActions: (actions: unknown[], page: ApiRecord) => [
      ...actions,
      {
        name: 'place',
        label: page.meta.ancestors?.at(-1)?.ID === 7 ? 'In page 7' : 'At the root',
        onClick: vi.fn(),
      },
    ],
  });
  const server = serveState('published', { extensions: [url] });
  server.tree = createList([15, 7]);
  let saves = 0;
  const hold = createHold(formPatch('edit'), () => {
    saves += 1;
    const title = saves === 1 ? 'About them' : 'About them again';
    changePage(server, { status: 'modified', title }, saves === 1 ? '"p2"' : '"p4"');
    server.content = { ...server.content, Title: title };
    setStoredTitle(server, title);
    return server.content;
  });
  const requests = stubServer(server, [
    hold.route,
    moveRoute(server, 15, () => {
      changePage(server, { ancestors: [PAGE_7] }, '"p3"');
      server.content = changePreviewUrl(server.content, link('page-7/'));
      server.settings = changePreviewUrl(server.settings, link('page-7/'));
      setPrefix(server, 'http://localhost/page-7/');
      server.tree = createList([7], { parents: [7] });
    }),
    ...listRoutes(server, () => [15]),
  ]);
  await renderActions();
  await screen.findByRole('button', { name: 'At the root' });
  await makeDirty('edit');
  hold.arm();
  await userEvent.click(getButton('Save'));
  await waitFor(() => expect(hold.isSent()).toBe(true));
  if (typed !== '') {
    await userEvent.type(await findPageName(), typed);
  }
  await dragPage(15, 7, MIDDLE);
  await waitForCrumbs('Page 7');
  await flush();

  const released = requests.length;

  hold.release();

  // The save reads the schema after its answer, so the form holds that answer by then
  await settle(() =>
    expect(countOf(requests.slice(released), schemaRequest(15))).toBeGreaterThan(0),
  );
  await screen.findByRole('button', { name: 'In page 7' });
  await settle(() => expect(readHrefs()).toContain(link('page-7/')));
  expect(queryButton('At the root')).toBeNull();
  expect(readPageName()).toBe(`About them${typed}`);
  if (typed === '') {
    expect(getButton('Saved')).toBeTruthy();
    expect(countOf(requests, formPatch('edit'))).toBe(1);
  } else {
    expectUsable('Save');
    await userEvent.click(getButton('Save'));
    await waitFor(() => expect(readIfMatch()).toHaveLength(2));
    expect(readIfMatch()[1]).toBe('"p3"');
    expect(requests.filter(({ method }) => method === 'PATCH')[1].body).toEqual({
      Title: 'About them again',
    });
  }
});

test('a move that comes while the form still loads is followed', async () => {
  const { server, move } = serveReorder();
  const hold = createHold(schemaRequest(15), () => server.contentSchema);
  hold.arm();
  const requests = stubServer(server, [move, hold.route]);
  renderPage('edit/15', {
    extra: (
      <>
        <ToastsContainer />
        <ModalHost />
      </>
    ),
  });
  await findItem('Page 15');
  await waitFor(() => expect(hold.isSent()).toBe(true));
  const start = requests.length;
  await dragPage(15, 7, LOWER);
  await settle(() => expect(countOf(requests.slice(start), record(15))).toBeGreaterThan(0));

  hold.release();

  await findPageName();
  await waitFor(() => expectUsable('Publish'));
  expect(queryButton('Published')).toBeNull();
});
