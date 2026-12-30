import userEvent from '@testing-library/user-event';
import { screen, waitFor } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import {
  createList,
  findItem,
  LOWER,
  UPPER,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { record } from '../../PageTree/tests/pageTreeHarness';
import {
  createSettingsState,
  createState,
  DISABLED,
  findMoreOptions,
  formPatch,
  getButton,
  makeDirty,
  operationRequest,
  queryButton,
  readIfMatch,
  readState,
  refuse,
  renderActions,
  serveState,
  stubServer,
  type View,
} from './pageActionsHarness';
import {
  findPageName,
  readHeadings,
  schemaRequest,
  settingsRequest,
  settingsSchemaRequest,
} from './pageScreenHarness';
import {
  changeRecord,
  changePage,
  markModified,
  setStoredTitle,
  createHold,
  countOf,
  clickInNav,
  dragPage,
  servePages,
  moveRoute,
  settle,
  setUpPageFollow,
  schemaOf,
  expectUsable,
  readPageName,
  typePageName,
  serveReorder,
} from './pageFollowHarness';

setUpPageFollow();

test.each<View>(['edit', 'settings'])(
  'a move of another page makes the %s form read nothing',
  async (view) => {
    const server = servePages([15, 7, 8]);
    const requests = stubServer(server, [
      moveRoute(server, 8, () => {
        server.tree = createList([15, 8, 7]);
      }),
    ]);
    await renderActions(view);
    await makeDirty(view);
    const readBox = () =>
      screen.getByRole<HTMLInputElement>('checkbox', { name: 'Show in menus?' }).checked;
    const edited = view === 'edit' ? 'About them' : readBox();
    const start = requests.length;

    await dragPage(8, 15, LOWER);

    await settle(() => expect(countOf(requests.slice(start), record(15))).toBeGreaterThan(0));
    const sent = requests.slice(start);
    expect(countOf(sent, record(15))).toBe(1);
    expect(countOf(sent, schemaRequest(15))).toBe(0);
    expect(countOf(sent, settingsRequest(15))).toBe(0);
    expect(countOf(sent, settingsSchemaRequest(15))).toBe(0);
    expect(view === 'edit' ? readPageName() : readBox()).toBe(edited);
  },
);

test('a form whose record still differs reads once, not again and again', async () => {
  const server = servePages();
  const requests = stubServer(server, [
    moveRoute(server, 15, () => {
      server.content = changeRecord(server.content, { status: 'modified' });
      server.tree = createList([7, 15]);
    }),
  ]);
  await renderActions('settings');
  const start = requests.length;

  await dragPage(15, 7, LOWER);

  await settle(() =>
    expect(countOf(requests.slice(start), settingsSchemaRequest(15))).toBeGreaterThan(0),
  );
  await flush();
  expect(countOf(requests.slice(start), settingsSchemaRequest(15))).toBe(1);
  expect(countOf(requests.slice(start), settingsRequest(15))).toBe(1);
});

test('a failed read shows its message, keeps the edit, and the next answer tries again', async () => {
  const server = servePages([15, 7, 8]);
  let isFailing = false;
  const requests = stubServer(server, [
    moveRoute(server, 15, () => {
      isFailing = true;
      markModified(server);
      server.tree = createList([7, 15, 8]);
    }),
    moveRoute(server, 8, () => {
      server.tree = createList([8, 7, 15]);
    }),
    [
      schemaRequest(15),
      () => {
        if (isFailing) {
          isFailing = false;
          return refuse(500, 'server_error', 'The server failed.')();
        }
        return json(200, server.contentSchema);
      },
    ],
  ]);
  await renderActions();
  await makeDirty('edit');
  const start = requests.length;

  await dragPage(15, 7, LOWER);

  await settle(() =>
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toContainEqual(
      expect.stringContaining('The server failed.'),
    ),
  );
  expect(readPageName()).toBe('About them');
  expect(countOf(requests.slice(start), schemaRequest(15))).toBe(1);
  await dragPage(8, 7, UPPER);
  await settle(() => expect(countOf(requests.slice(start), schemaRequest(15))).toBe(2));
  await typePageName('About us');
  expectUsable('Publish');
  expect(queryButton('Published')).toBeNull();
});

test('an answer that comes after the user left the page changes nothing', async () => {
  const { server, move } = serveReorder();
  const hold = createHold(schemaRequest(15), () => server.contentSchema);
  stubServer(server, [move, hold.route]);
  await renderActions();
  hold.arm();
  await dragPage(15, 7, LOWER);
  await waitFor(() => expect(hold.isSent()).toBe(true));
  await userEvent.click(clickInNav('Breadcrumb', 'Site pages'));
  await screen.findByText('Choose a page in the tree to edit it.');

  hold.release();
  await flush();

  expect(screen.getByText('Choose a page in the tree to edit it.')).toBeTruthy();
  expect(readHeadings()).toEqual(['Site pages']);
  expect(screen.queryByRole('alert')).toBeNull();
});

test.each<View>(['edit', 'settings'])(
  'opening the %s form of a page sends each read once',
  async (view) => {
    const requests = stubServer(servePages([15]));

    await renderActions(view);
    await findItem('Page 15');
    await findMoreOptions();
    await flush();

    const isContent = view === 'edit';
    expect(countOf(requests, record(15))).toBe(1);
    expect(countOf(requests, schemaRequest(15))).toBe(isContent ? 1 : 0);
    expect(countOf(requests, settingsRequest(15))).toBe(isContent ? 0 : 1);
    expect(countOf(requests, settingsSchemaRequest(15))).toBe(isContent ? 0 : 1);
    expect(getButton('Published')).toBeTruthy();
  },
);

test.each([
  { name: 'under 5 s old is taken', age: 4999, isTaken: true },
  { name: '5 s old is not taken', age: 5000, isTaken: false },
])('a shared answer that is $name by the content form', async ({ age, isTaken }) => {
  const server = servePages([15]);
  const hold = createHold(record(15), () => server.content);
  const requests = stubServer(server, [hold.route]);
  const openedAt = new Date('2026-05-01T10:00:00Z').getTime();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(openedAt);
  await renderActions('settings');
  await flush();
  server.content = changeRecord(server.content, { status: 'modified' });
  if (!isTaken) {
    hold.arm();
  }
  vi.setSystemTime(openedAt + age);

  await userEvent.click(clickInNav('Page forms', 'Content'));

  if (isTaken) {
    await findPageName();
    expect(readState(await screen.findByRole('button', { name: 'Published' }))).toEqual(DISABLED);
    await flush();
    expect(countOf(requests, record(15))).toBe(1);
  } else {
    await waitFor(() => expect(hold.isSent()).toBe(true));
    await flush();
    expect(queryButton(/^Publish(ed)?$/)).toBeNull();
    hold.release();
    await screen.findByRole('button', { name: 'Publish' });
    await flush();
    expectUsable('Publish');
    expect(countOf(requests, record(15))).toBe(2);
    expect(countOf(requests, schemaRequest(15))).toBe(1);
  }
});

test.each<View>(['edit', 'settings'])(
  'a save of the %s form sends each read after it once',
  async (view) => {
    const server = servePages([15]);
    const hold = createHold(schemaOf(view), () =>
      view === 'edit' ? server.contentSchema : server.settingsSchema,
    );
    const requests = stubServer(server, [
      hold.route,
      [
        formPatch(view),
        () => {
          hold.arm();
          changePage(server, { status: 'modified' });
          if (view === 'edit') {
            server.content = { ...server.content, Title: 'About them' };
            setStoredTitle(server, 'About them');
            return json(200, server.content);
          }
          server.settings = { ...server.settings, ShowInMenus: !server.settings.ShowInMenus };
          return json(200, server.settings);
        },
      ],
    ]);
    await renderActions(view);
    await makeDirty(view);
    const start = requests.length;

    await userEvent.click(getButton('Save'));
    await waitFor(() => expect(hold.isSent()).toBe(true));
    await settle(() => expect(countOf(requests.slice(start), record(15))).toBeGreaterThan(0));
    hold.release();
    await screen.findByRole('button', { name: 'Saved' });
    await flush();

    const sent = requests.slice(start);
    expect(countOf(sent, record(15))).toBe(1);
    expect(countOf(sent, schemaOf(view))).toBe(1);
    expect(countOf(sent, settingsRequest(15))).toBe(0);
    expect(countOf(sent, formPatch(view))).toBe(1);
  },
);

test.each<View>(['edit', 'settings'])(
  'Publish on the %s form sends each read after it once',
  async (view) => {
    const server = serveState('draft');
    const hold = createHold(schemaOf(view), () =>
      view === 'edit' ? server.contentSchema : server.settingsSchema,
    );
    const requests = stubServer(server, [
      hold.route,
      [
        operationRequest('publish'),
        () => {
          hold.arm();
          server.content = createState('published', { token: '"p2"' });
          server.settings = createSettingsState('published', { token: '"p2"' });
          server.contentSchema = { ...server.contentSchema, etag: '"p2"' };
          server.settingsSchema = { ...server.settingsSchema, etag: '"p2"' };
          return json(200, server.content);
        },
      ],
    ]);
    await renderActions(view);
    await findMoreOptions();
    const start = requests.length;

    await userEvent.click(getButton('Publish'));
    await waitFor(() => expect(hold.isSent()).toBe(true));
    await settle(() => expect(countOf(requests.slice(start), record(15))).toBeGreaterThan(0));
    hold.release();
    await waitFor(() => expect(readState(getButton('Published'))).toEqual(DISABLED));
    await flush();

    const sent = requests.slice(start);
    expect(countOf(sent, schemaOf(view))).toBe(1);
    expect(countOf(sent, record(15))).toBe(view === 'edit' ? 2 : 1);
    expect(countOf(sent, settingsRequest(15))).toBe(view === 'edit' ? 0 : 1);
  },
);

test('text typed while publish runs stays, and the next save sends it', async () => {
  const server = serveState('draft');
  const hold = createHold(operationRequest('publish'), () => {
    server.content = createState('published', { token: '"p2"' });
    server.settings = createSettingsState('published', { token: '"p2"' });
    server.contentSchema = { ...server.contentSchema, etag: '"p2"' };
    return server.content;
  });
  const requests = stubServer(server, [
    hold.route,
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
  await findMoreOptions();
  hold.arm();
  await userEvent.click(getButton('Publish'));
  await waitFor(() => expect(hold.isSent()).toBe(true));
  await typePageName('About them');
  const start = requests.length;

  hold.release();

  await screen.findByText('Published Landing page "About us"');
  await settle(() => expect(countOf(requests.slice(start), schemaRequest(15))).toBe(1));
  expect(readPageName()).toBe('About them');
  expectUsable('Save');
  await userEvent.click(getButton('Save'));
  await waitFor(() => expect(readIfMatch()).toEqual(['"p2"']));
  expect(requests.find(({ method }) => method === 'PATCH')?.body).toEqual({ Title: 'About them' });
});
