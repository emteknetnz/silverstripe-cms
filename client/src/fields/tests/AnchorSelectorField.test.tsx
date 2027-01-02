import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { json } from '../../../../../admin/client/src/esm/tests/shellHarness';
import {
  anchors,
  anchorsPath,
  anchorsRoute,
  FIELD,
  getCombobox,
  getInput,
  openAnchorDialog,
  readFormAnchor,
  readOffered,
  renderAnchor,
  settle,
  waitingAnchors,
} from './anchorHarness';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const waitForOffered = (...items: string[]) =>
  waitFor(() => expect(readOffered()).toEqual(items), { timeout: 100 });

const choosePage = (id: number) =>
  fireEvent.click(screen.getByRole('button', { name: `Page ${id}` }));

const type = (text: string) => fireEvent.change(getInput(), { target: { value: text } });

const getRead = (page: number) => ({ method: 'GET', path: anchorsPath(page), query: {} });

test('the field suggests the anchors of the chosen page', async () => {
  const { requests } = renderAnchor([anchorsRoute(6, anchors('first', 'second'))]);
  await waitForOffered('first', 'second');
  const input = getCombobox();
  expect(input.tagName).toBe('INPUT');
  expect(input.getAttribute('type')).toBe('text');
  expect(input.id).toBe(FIELD.id);
  expect(input.value).toBe('');
  expect(input.placeholder).toBe('Select or enter anchor');
  expect(requests).toEqual([getRead(6)]);
});

test('an answer for a page that is no longer chosen never shows', async () => {
  const six = waitingAnchors();
  renderAnchor([anchorsRoute(6, six.reply), anchorsRoute(7, anchors('seven'))]);
  choosePage(7);
  await waitForOffered('seven');
  await settle(() => six.release('six'));
  expect(readOffered()).toEqual(['seven']);
});

test('another page takes the old suggestions away at once and keeps the text', async () => {
  const seven = waitingAnchors();
  renderAnchor([anchorsRoute(6, anchors('six')), anchorsRoute(7, seven.reply)], {
    values: { Anchor: 'six' },
  });
  const expectText = () => {
    expect(getInput().value).toBe('six');
    expect(readFormAnchor()).toBe('six');
  };
  await waitForOffered('six');
  choosePage(7);
  expect(readOffered()).toEqual([]);
  expectText();
  await settle(() => seven.release('seven'));
  await waitForOffered('seven');
  expectText();
  choosePage(0);
  expect(readOffered()).toEqual([]);
  expectText();
});

test.each([
  { name: 'the root', page: 0 },
  { name: 'an empty value', page: '' },
  { name: 'null', page: null },
])('no page, as $name, sends no request', async ({ page }) => {
  const { requests } = renderAnchor([anchorsRoute(6, anchors('first'))], {
    values: { PageID: page },
  });
  await settle();
  expect(readOffered()).toEqual([]);
  expect(requests).toEqual([]);
  choosePage(6);
  await waitForOffered('first');
  expect(requests).toEqual([getRead(6)]);
});

test('a failed read still takes typed text', async () => {
  const failed = () =>
    json(500, {
      status: 'error',
      errors: [{ type: 'error', code: 'server_error', value: 'Broken' }],
    });
  const { requests } = renderAnchor([anchorsRoute(6, failed), anchorsRoute(7, anchors('seven'))], {
    unsaved: { pageId: 6, anchors: ['draft'] },
  });
  await waitFor(() => expect(requests).toHaveLength(1), { timeout: 100 });
  await settle();
  expect(readOffered()).toEqual(['draft']);
  expect(getInput().disabled).toBe(false);
  expect(getInput().readOnly).toBe(false);
  type('typed');
  expect(getInput().value).toBe('typed');
  expect(readFormAnchor()).toBe('typed');
  choosePage(7);
  await waitForOffered('seven');
  expect(getInput().value).toBe('typed');
});

test('any text goes to the form as a string', async () => {
  renderAnchor([anchorsRoute(6, anchors('first'))], { values: { Anchor: 'stored' } });
  await waitForOffered('first');
  expect(getInput().value).toBe('stored');
  for (const text of ['first', 'not-listed', '']) {
    type(text);
    expect(readFormAnchor()).toBe(text);
    expect(getInput().value).toBe(text);
  }
});

test('unsaved anchors are suggested on their page only, each once', async () => {
  const six = waitingAnchors();
  renderAnchor([anchorsRoute(6, six.reply), anchorsRoute(7, anchors('seven'))], {
    unsaved: { pageId: 6, anchors: ['draft', 'first', 'draft'] },
  });
  expect(readOffered()).toEqual(['draft', 'first']);
  await settle(() => six.release('first', 'second'));
  await waitForOffered('first', 'second', 'draft');
  choosePage(7);
  await waitForOffered('seven');
  choosePage(6);
  await waitForOffered('first', 'second', 'draft');
});

test('a new render with another page and other unsaved anchors shows those', async () => {
  const { rerender } = renderAnchor(
    [anchorsRoute(6, anchors('six')), anchorsRoute(7, anchors('seven'))],
    { unsaved: { pageId: 6, anchors: ['a'] } },
  );
  await waitForOffered('six', 'a');
  rerender({ values: { PageID: 7, Anchor: 'kept' }, unsaved: { pageId: 7, anchors: ['b'] } });
  await waitForOffered('seven', 'b');
  expect(getInput().value).toBe('kept');
});

test.each([
  { name: 'read-only', readOnly: true, disabled: false },
  { name: 'disabled', readOnly: false, disabled: true },
])('a $name field shows its text and asks nothing', async ({ readOnly, disabled }) => {
  const { requests } = renderAnchor([], {
    values: { Anchor: 'stored' },
    unsaved: { pageId: 6, anchors: ['draft'] },
    overrides: { readOnly, disabled },
  });
  await settle();
  expect(getInput().value).toBe('stored');
  expect(getInput().readOnly).toBe(readOnly);
  expect(getInput().disabled).toBe(disabled);
  expect(readOffered()).toEqual([]);
  expect(requests).toEqual([]);
});

test('the anchors are read again when the field mounts again', async () => {
  const { requests, rerender } = renderAnchor([
    anchorsRoute(6, anchors('old'), anchors('old', 'new')),
  ]);
  await waitForOffered('old');
  rerender({ isShown: false });
  rerender({ isShown: true });
  await waitForOffered('old', 'new');
  expect(requests).toEqual([getRead(6), getRead(6)]);
});

test('the input carries the error, the description and the blur', () => {
  const onBlur = vi.fn();
  const { rerender } = renderAnchor([anchorsRoute(6, anchors())], {
    overrides: { message: 'Wrong', describedBy: 'x-error', onBlur },
  });
  expect(getInput().getAttribute('aria-invalid')).toBe('true');
  expect(getInput().getAttribute('aria-describedby')).toBe('x-error');
  fireEvent.blur(getInput());
  expect(onBlur).toHaveBeenCalledTimes(1);
  rerender({ overrides: { message: null, describedBy: undefined, onBlur } });
  expect(getInput().getAttribute('aria-invalid')).toBe('false');
  expect(getInput().hasAttribute('aria-describedby')).toBe(false);
});

test('an answer that arrives after the field is gone does nothing', async () => {
  const error = vi.spyOn(console, 'error');
  const six = waitingAnchors();
  const { rerender } = renderAnchor([anchorsRoute(6, six.reply)], { values: { Anchor: 'kept' } });
  rerender({ isShown: false });
  await settle(() => six.release('late'));
  expect(readFormAnchor()).toBe('kept');
  expect(error).not.toHaveBeenCalled();
});

test('inside a dialog the field works with the page of the form', async () => {
  const { dialog, input, onSubmit, requests } = await openAnchorDialog();
  await waitFor(() => expect(readOffered(input)).toEqual(['first', 'draft']), { timeout: 100 });
  fireEvent.change(input, { target: { value: 'draft' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Insert link' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalled(), { timeout: 100 });
  const posts = requests.filter((request) => request.method === 'POST');
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ body: { PageID: 6, Anchor: 'draft' } });
  expect(onSubmit.mock.calls).toEqual([
    [{ PageID: 6, Anchor: 'draft', Description: '', TargetBlank: null }, {}],
  ]);
});

test('Escape in the anchor input closes the dialog', async () => {
  const { closed, input } = await openAnchorDialog();
  await waitFor(() => expect(readOffered(input)).toEqual(['first', 'draft']), { timeout: 100 });
  input.focus();
  const escape = { key: 'Escape', code: 'Escape', keyCode: 27 };
  fireEvent.keyDown(input, escape);
  fireEvent.keyUp(input, escape);
  await expect(closed).resolves.toBeUndefined();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull(), { timeout: 100 });
});
