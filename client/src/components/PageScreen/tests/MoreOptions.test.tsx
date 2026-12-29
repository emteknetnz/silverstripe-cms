import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { expectConsole } from '../../../../../../../../tests/setup/console-guard';
import { seedExtension } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import {
  createDeferred,
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import type { ApiRecord } from '../../../../../../admin/client/src/contract/types';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import {
  DISABLED,
  answerDialog,
  createState,
  findMoreOptions,
  getButton,
  getMoreOptions,
  makeDirty,
  openPanel,
  operationRequest,
  queryButton,
  readState,
  readWrites,
  renderActions,
  serveState,
  stubServer,
} from './pageActionsHarness';
import { seedPageFiles } from './pageScreenHarness';

const CONFIRM_LINES = createState('published').meta.confirm!.unpublish.split('\n').filter(Boolean);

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

test.each<{ name: string; confirm: Record<string, string> | undefined }>([
  { name: 'no unpublish message', confirm: { archive: 'Archive it?' } },
  { name: 'no confirm key', confirm: undefined },
])('unpublish with $name sends at once, with no dialog', async ({ confirm }) => {
  const server = serveState('published');
  server.content.meta.confirm = confirm;
  const requests = stubServer(server, [
    [
      operationRequest('unpublish'),
      () => {
        server.content = createState('draft');
        return json(200, server.content);
      },
    ],
  ]);
  await renderActions();
  await openPanel();
  await userEvent.click(getButton('Unpublish'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(await screen.findByText('Unpublished Landing page "About us"')).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(readWrites(requests)).toEqual([operationRequest('unpublish')]);
});

test('publish with a message asks before it saves, and Cancel sends nothing', async () => {
  const server = serveState('published');
  server.content.meta.confirm = { publish: 'Publish it now?' };
  const requests = stubServer(server);
  await renderActions();
  await findMoreOptions();
  await makeDirty('edit');
  await userEvent.click(getButton('Publish'));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByText('Publish it now?')).toBeTruthy();
  await flush();
  expect(readWrites(requests)).toEqual([]);
  await answerDialog('Cancel');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await flush();
  expect(readWrites(requests)).toEqual([]);
});

const EDITED = '2026-03-09 14:05:06';
const PUBLISHED = '2026-03-08 00:07:00';

test.each([
  {
    lang: 'en',
    lastEdited: EDITED,
    lastPublished: PUBLISHED,
    text: /Last saved:?\s*03\/09\/2026, 14:05\s*Last published:?\s*03\/08\/2026, 00:07/,
  },
  {
    lang: 'en',
    lastEdited: EDITED,
    lastPublished: null,
    text: /Last saved:?\s*03\/09\/2026, 14:05\s*Not published/,
  },
  {
    lang: 'de',
    lastEdited: EDITED,
    lastPublished: PUBLISHED,
    text: /Last saved:?\s*09\.03\.2026, 14:05\s*Last published:?\s*08\.03\.2026, 00:07/,
  },
  {
    // An hour that the time zone of the webserver skips, so a date read as local time shows 03:30
    lang: 'en',
    lastEdited: '2026-09-27 02:30:00',
    lastPublished: null,
    text: /Last saved:?\s*09\/27\/2026, 02:30\s*Not published/,
  },
])(
  'the panel shows $lastEdited and $lastPublished in the language $lang',
  async ({ lang, lastEdited, lastPublished, text }) => {
    document.documentElement.lang = lang;
    stubServer(serveState('published', { lastEdited, lastPublished }));
    await renderActions();
    await findMoreOptions();
    expect(document.body.textContent).not.toContain('Last saved');
    await openPanel();
    expect(document.body.textContent).toMatch(text);
    if (lastPublished === null) {
      expect(document.body.textContent).not.toContain('Last published');
    }
  },
);

test.each([
  { way: 'a second click', isEscape: false, close: () => openPanel() },
  {
    way: 'Escape on the button',
    isEscape: true,
    close: () => userEvent.keyboard('{Escape}'),
  },
  {
    way: 'Escape in the panel',
    isEscape: true,
    close: async () => {
      act(() => getButton('Unpublish').focus());
      await userEvent.keyboard('{Escape}');
    },
  },
  {
    way: 'a click outside',
    isEscape: false,
    close: () => userEvent.click(screen.getByRole('heading', { level: 1 })),
  },
])('More options closes on $way', async ({ isEscape, close }) => {
  const requests = stubServer(serveState('published'));
  await renderActions();
  const button = await findMoreOptions();
  expect(button.getAttribute('aria-expanded')).toBe('false');
  await openPanel();
  expect(button.getAttribute('aria-expanded')).toBe('true');
  expect(getButton('Unpublish')).toBeTruthy();
  await close();
  expect(button.getAttribute('aria-expanded')).toBe('false');
  expect(queryButton('Unpublish')).toBeNull();
  if (isEscape) {
    expect(document.activeElement).toBe(button);
  }
  await flush();
  expect(readWrites(requests)).toEqual([]);
});

test('an extension adds, moves and removes actions', async () => {
  const url = '/page-actions-ext.js';
  const onShare = vi.fn();
  const onAudit = vi.fn();
  const onLocked = vi.fn();
  const updatePageActions = vi.fn<(actions: { name: string }[], page: ApiRecord) => unknown>(
    (actions) => [
      ...actions.filter(({ name }) => name !== 'unpublish'),
      { name: 'share', label: 'Share', onClick: onShare },
      { name: 'audit', label: 'Audit', onClick: onAudit, group: 'more' },
      { name: 'locked', label: 'Locked', onClick: onLocked, disabled: true },
    ],
  );
  await seedExtension(url, { updatePageActions });
  const server = serveState('published', { extensions: [url] });
  server.content.meta.hasChildren = false;
  stubServer(server);
  await renderActions();
  await findMoreOptions();
  const names = screen.getAllByRole('button').map((button) => button.textContent);
  expect(
    names.filter((name) => ['Published', 'Share', 'Locked', 'Audit'].includes(name ?? '')),
  ).toEqual(['Published', 'Share', 'Locked']);
  await userEvent.click(getButton('Share'));
  expect(onShare).toHaveBeenCalledTimes(1);
  expect(readState(getButton('Locked'))).toEqual(DISABLED);
  await userEvent.click(getButton('Locked'));
  expect(onLocked).not.toHaveBeenCalled();
  await openPanel();
  expect(queryButton('Unpublish')).toBeNull();
  await userEvent.click(getButton('Audit'));
  expect(onAudit).toHaveBeenCalledTimes(1);
  expect(getMoreOptions().getAttribute('aria-expanded')).toBe('false');
  expect(queryButton('Audit')).toBeNull();
  expect(document.activeElement).toBe(getMoreOptions());
  const [actions, page] = updatePageActions.mock.calls[0];
  expect(actions.map(({ name }) => name)).toEqual(['publish', 'unpublish', 'duplicate', 'archive']);
  expect([page.ID, page.meta.status]).toEqual([15, 'published']);
});

test.each([
  { way: 'Cancel', dismiss: () => answerDialog('Cancel') },
  {
    way: 'Escape',
    // user-event sends keyCode 0 and reactstrap closes on keyCode 27, so the key press is fired by hand
    dismiss: () => {
      const key = { key: 'Escape', code: 'Escape', keyCode: 27 };
      fireEvent.keyDown(document.activeElement!, key);
      fireEvent.keyUp(document.activeElement!, key);
      return Promise.resolve();
    },
  },
])('unpublish asks first, and $way sends nothing', async ({ dismiss }) => {
  const requests = stubServer(serveState('published'));
  await renderActions();
  await openPanel();
  await userEvent.click(getButton('Unpublish'));
  const dialog = await screen.findByRole('dialog');
  expect(within(dialog).getByRole('heading', { name: 'Unpublish' })).toBeTruthy();
  expect(within(dialog).getByRole('button', { name: 'Unpublish' })).toBeTruthy();
  expect(CONFIRM_LINES).toHaveLength(2);
  CONFIRM_LINES.forEach((line) => expect(dialog.textContent).toContain(line));
  expect(getMoreOptions().getAttribute('aria-expanded')).toBe('false');
  await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
  await dismiss();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await flush();
  expect(readWrites(requests)).toEqual([]);
  await waitFor(() => expect(document.activeElement).toBe(getMoreOptions()));
});

test('an extension action is busy until its promise settles', async () => {
  const url = '/page-actions-busy-ext.js';
  const work = createDeferred<void>();
  const onShare = vi.fn(() => work.promise);
  await seedExtension(url, {
    updatePageActions: (actions: unknown[]) => [
      ...actions,
      { name: 'share', label: 'Share', onClick: onShare },
    ],
  });
  stubServer(serveState('published', { extensions: [url] }));
  await renderActions();
  const share = await screen.findByRole('button', { name: 'Share' });
  await userEvent.click(share);
  await userEvent.click(share);
  expect(onShare).toHaveBeenCalledTimes(1);
  expect(share.getAttribute('aria-busy')).toBe('true');
  expect(share.getAttribute('aria-disabled')).toBe('true');
  work.resolve();
  await waitFor(() => expect(share.getAttribute('aria-busy')).toBeNull());
  expect(share.getAttribute('aria-disabled')).toBeNull();
});

test.each([
  { name: 'nothing', url: '/page-actions-none-ext.js', result: undefined },
  {
    name: 'an action with no onClick',
    url: '/page-actions-partial-ext.js',
    result: [{ name: 'share', label: 'Share' }],
  },
])('an updatePageActions that returns $name leaves the core actions', async ({ url, result }) => {
  const errors = vi.spyOn(console, 'error');
  await seedExtension(url, { updatePageActions: () => result });
  stubServer(serveState('published', { extensions: [url] }));
  await renderActions();
  await openPanel();
  expect(getButton('Published')).toBeTruthy();
  expect(getButton('Unpublish')).toBeTruthy();
  expect(queryButton('Share')).toBeNull();
  const logged = errors.mock.calls.filter((args) =>
    args.map(String).join(' ').includes('updatePageActions'),
  );
  expect(logged.length).toBeGreaterThan(0);
  // One for each logged call, because the number of renders is not fixed
  logged.forEach(() => expectConsole('error', 'updatePageActions'));
});
