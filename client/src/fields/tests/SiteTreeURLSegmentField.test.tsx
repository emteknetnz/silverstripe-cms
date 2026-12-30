import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';
import { json } from '../../../../../admin/client/src/esm/tests/shellHarness';
import {
  advance,
  changeTitle,
  createWaitingAnswer,
  editSegment,
  flush,
  getButton,
  getInput,
  queryButton,
  queryInput,
  readHref,
  readLinkText,
  readValue,
  renderSegment,
  suggestion,
  typeSegment,
  useDebounceTimers,
  waitThePause,
} from './urlSegmentHarness';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const address = (value: string) => `https://example.com/${value}?stage=Stage`;

const waitForClosed = () => waitFor(() => expect(queryInput()).toBeNull());

const waitForFocus = (name: string) =>
  waitFor(() => expect(document.activeElement).toBe(getButton(name)));

const pressEscapeInInput = () =>
  fireEvent.keyDown(getInput(), { key: 'Escape', code: 'Escape', keyCode: 27 });

test('the field shows the address as a link that opens a new tab, with "Edit"', () => {
  const { requests } = renderSegment();
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(readLinkText()).toBe(address('about-us'));
  expect(readHref()).toBe(address('about-us'));
  expect(screen.getByRole('link').getAttribute('target')).toBe('_blank');
  expect(getButton('Edit')).toBeTruthy();
  expect(queryInput()).toBeNull();
  for (const name of ['OK', 'Cancel', 'Update URL']) {
    expect(queryButton(name)).toBeNull();
  }
  expect(requests).toHaveLength(0);
});

test.each([
  {
    case: 'an address of 55 characters is whole',
    value: 'abcdefghijklmnopqrstuvw',
    text: 'https://example.com/abcdefghijklmnopqrstuvw?stage=Stage',
  },
  {
    case: 'an address of 56 characters loses its middle',
    value: 'abcdefghijklmnopqrstuvwx',
    text: 'https://example.com/abcdef...klmnopqrstuvwx?stage=Stage',
  },
])('$case, and the link keeps the full address', ({ value, text }) => {
  renderSegment({ value });
  expect(readLinkText()).toBe(text);
  expect(readHref()).toBe(address(value));
});

test('a read-only field shows the link alone and follows no title', async () => {
  useDebounceTimers();
  const { requests } = renderSegment({ value: 'new-page', readOnly: true });
  changeTitle('Renamed');
  await waitThePause();
  expect(readLinkText()).toBe(address('new-page'));
  expect(screen.queryByRole('button')).toBeNull();
  expect(queryInput()).toBeNull();
  expect(requests).toHaveLength(0);
  expect(readValue()).toBe('new-page');
});

test('"Edit" opens a described input with "OK" and "Cancel", and focuses it', async () => {
  const { requests } = renderSegment({ description: 'Help text' });
  await userEvent.click(getButton('Edit'));
  const input = getInput();
  expect(input.value).toBe('about-us');
  await waitFor(() => expect(document.activeElement).toBe(input));
  const description = screen.getByText('Help text').closest('[id]');
  expect(description?.id).toMatch(/-description$/);
  expect(input.getAttribute('aria-describedby')).toBe(description?.id);
  expect(getButton('OK')).toBeTruthy();
  expect(getButton('Cancel')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
  expect(queryButton('Edit')).toBeNull();
  expect(requests).toHaveLength(0);
});

test.each([
  { way: '"OK"', take: () => userEvent.click(getButton('OK')) },
  {
    way: 'Enter',
    take: async () => {
      await userEvent.click(getInput());
      await userEvent.keyboard('{Enter}');
    },
  },
])('$way takes the suggestion of the typed text and submits no form', async ({ take }) => {
  const { requests, onSubmit } = renderSegment({ answers: [suggestion('our-team-2')] });
  await editSegment('Our Team');
  await take();
  await waitForClosed();
  expect(requests).toHaveLength(1);
  expect(requests[0].body).toEqual({ Title: 'Our Team', ParentID: 6, id: 15 });
  expect(readLinkText()).toBe(address('our-team-2'));
  expect(readValue()).toBe('our-team-2');
  await waitForFocus('Edit');
  expect(onSubmit).not.toHaveBeenCalled();
});

test('the request for a new page has no id', async () => {
  const helper = {
    kind: 'url-segment' as const,
    resource: 'cms/pages',
    operation: 'suggest-url-segment',
    parent: 0,
  };
  const { requests } = renderSegment({ helper, answers: [suggestion('our-team')] });
  await editSegment('Our Team');
  await userEvent.click(getButton('OK'));
  await waitForClosed();
  expect(requests[0].body).toEqual({ Title: 'Our Team', ParentID: 0 });
  expect(requests[0].body).not.toHaveProperty('id');
});

test.each([
  { case: 'an empty text', text: '' },
  { case: 'a text of spaces', text: '   ' },
])('$case cannot be taken by "OK" or Enter', async ({ text }) => {
  const { requests, onSubmit } = renderSegment();
  await editSegment(text);
  if (!getButton('OK').disabled) {
    await userEvent.click(getButton('OK'));
  }
  await userEvent.click(getInput());
  await userEvent.keyboard('{Enter}');
  expect(requests).toHaveLength(0);
  expect(queryInput()).toBeTruthy();
  expect(readValue()).toBe('about-us');
  expect(onSubmit).not.toHaveBeenCalled();
});

test.each([
  { way: '"Cancel"', cancel: () => userEvent.click(getButton('Cancel')) },
  {
    way: 'Escape',
    cancel: async () => {
      await userEvent.click(getInput());
      pressEscapeInInput();
    },
  },
])('$way puts the old value back', async ({ cancel }) => {
  const { requests } = renderSegment();
  await editSegment('other');
  await cancel();
  await waitForClosed();
  expect(readLinkText()).toBe(address('about-us'));
  expect(readValue()).toBe('about-us');
  await waitForFocus('Edit');
  expect(requests).toHaveLength(0);
  await userEvent.click(getButton('Edit'));
  expect(getInput().value).toBe('about-us');
});

test('an answer that comes after Escape is dropped', async () => {
  const waiting = createWaitingAnswer('other');
  const { requests } = renderSegment({ answers: [waiting.answer] });
  await editSegment('other');
  await userEvent.click(getButton('OK'));
  pressEscapeInInput();
  await flush(waiting.resolve);
  expect(requests).toHaveLength(1);
  expect(readValue()).toBe('about-us');
  expect(readLinkText()).toBe(address('about-us'));
});

test('a refused suggestion shows its message and keeps the text until it is taken', async () => {
  const refusal = {
    status: 'error',
    errors: [
      {
        type: 'error',
        code: 'validation_failed',
        value: 'The parent page does not exist.',
        field: 'ParentID',
      },
    ],
  };
  renderSegment({ answers: [() => json(422, refusal), suggestion('our-team')] });
  await editSegment('Our Team');
  await userEvent.click(getButton('OK'));
  expect((await screen.findByRole('alert')).textContent).toBe('The parent page does not exist.');
  expect(getInput().value).toBe('Our Team');
  expect(readValue()).toBe('about-us');
  await userEvent.click(getButton('OK'));
  await waitFor(() => expect(readValue()).toBe('our-team'));
  expect(screen.queryByRole('alert')).toBeNull();
});

test.each([
  { case: 'the default segment', value: 'new-page' },
  { case: 'a numbered default segment', value: 'new-page-2' },
])('the title of an unpublished page changes $case after a pause', async ({ value }) => {
  useDebounceTimers();
  const { requests } = renderSegment({ value, answers: [suggestion('renamed')] });
  changeTitle('Ren');
  await advance(300);
  changeTitle('Renamed');
  await advance(300);
  expect(requests).toHaveLength(0);
  await advance(400);
  await waitFor(() => expect(readValue()).toBe('renamed'));
  expect(requests).toHaveLength(1);
  expect(requests[0].body).toEqual({ Title: 'Renamed', ParentID: 6, id: 15 });
  expect(queryInput()).toBeNull();
  expect(queryButton('Update URL')).toBeNull();
});

test('the first title is not a change', async () => {
  useDebounceTimers();
  const { requests } = renderSegment({ value: 'new-page' });
  await waitThePause();
  expect(requests).toHaveLength(0);
  expect(queryButton('Update URL')).toBeNull();
  expect(screen.getByRole('link')).toBeTruthy();
});

test.each([
  { case: 'a published page', value: 'new-page', isPublished: true },
  { case: 'a segment of its own', value: 'about-us', isPublished: false },
])('$case offers "Update URL" after a new title', async ({ value, isPublished }) => {
  useDebounceTimers();
  const { requests } = renderSegment({
    value,
    segment: { isPublished },
    answers: [suggestion('about-them')],
  });
  changeTitle('About them');
  await waitThePause();
  expect(getButton('Update URL')).toBeTruthy();
  expect(requests).toHaveLength(0);
  expect(readValue()).toBe(value);
  fireEvent.click(getButton('Update URL'));
  await waitFor(() => expect(readValue()).toBe('about-them'));
  expect(requests).toHaveLength(1);
  expect(requests[0].body).toEqual({ Title: 'About them', ParentID: 6, id: 15 });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(queryButton('Update URL')).toBeNull();
});

test('"Update URL" on the home page asks first', async () => {
  useDebounceTimers();
  const { requests } = renderSegment({
    value: 'home',
    segment: { isPublished: true, isHomePage: true },
    answers: [suggestion('welcome')],
  });
  changeTitle('Welcome');
  await waitThePause();
  fireEvent.click(getButton('Update URL'));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByRole('heading', { name: 'Remove your home page?' })).toBeTruthy();
  expect(
    dialog.getByText(
      'Warning: This page is the home page. By changing the URL segment visitors will not be able to view it.',
    ),
  ).toBeTruthy();
  expect(dialog.getByRole('button', { name: 'Remove' })).toBeTruthy();
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  await advance(500);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(requests).toHaveLength(0);
  expect(readValue()).toBe('home');
  fireEvent.click(getButton('Update URL'));
  const again = within(await screen.findByRole('dialog'));
  fireEvent.click(again.getByRole('button', { name: 'Remove' }));
  await waitFor(() => expect(readValue()).toBe('welcome'));
  expect(requests).toHaveLength(1);
  expect(requests[0].body).toEqual({ Title: 'Welcome', ParentID: 6, id: 15 });
});

test('an answer that comes after a newer title is dropped', async () => {
  useDebounceTimers();
  const waiting = createWaitingAnswer('first');
  const { requests } = renderSegment({
    value: 'new-page',
    answers: [waiting.answer, suggestion('second')],
  });
  changeTitle('First');
  await waitThePause();
  expect(requests).toHaveLength(1);
  changeTitle('Second');
  waiting.resolve();
  await advance(50);
  expect(readValue()).toBe('new-page');
  await waitThePause();
  await waitFor(() => expect(readValue()).toBe('second'));
  expect(requests).toHaveLength(2);
  expect(requests[1].body).toHaveProperty('Title', 'Second');
});

test.each([
  { case: 'the default segment', value: 'new-page' },
  { case: 'a segment of its own', value: 'about-us' },
])('an empty title asks and offers nothing for $case', async ({ value }) => {
  useDebounceTimers();
  const { requests } = renderSegment({ value });
  changeTitle('');
  await waitThePause();
  expect(requests).toHaveLength(0);
  expect(queryButton('Update URL')).toBeNull();
  expect(readValue()).toBe(value);
});

test('the field follows a save, which is no change of the title', async () => {
  useDebounceTimers();
  const { requests, renderValues } = renderSegment();
  changeTitle('About them');
  await waitThePause();
  expect(getButton('Update URL')).toBeTruthy();
  renderValues({ Title: 'About them', URLSegment: 'about-them' });
  await waitThePause();
  expect(readLinkText()).toBe(address('about-them'));
  expect(queryButton('Update URL')).toBeNull();
  expect(requests).toHaveLength(0);
  renderValues({ Title: 'From the server', URLSegment: 'from-the-server' });
  await waitThePause();
  expect(readLinkText()).toBe(address('from-the-server'));
  expect(queryButton('Update URL')).toBeNull();
  expect(requests).toHaveLength(0);
  fireEvent.click(getButton('Edit'));
  expect(getInput().value).toBe('from-the-server');
});

test('a reread of an unsaved title with the same segment takes the offer away', async () => {
  useDebounceTimers();
  const { requests, reloadValues } = renderSegment();
  changeTitle('Unsaved');
  await waitThePause();
  expect(getButton('Update URL')).toBeTruthy();
  reloadValues({ Title: 'From the server', URLSegment: 'about-us' });
  await waitThePause();
  expect(queryButton('Update URL')).toBeNull();
  expect(requests).toHaveLength(0);
});

test('a reread of an unsaved title on a new page asks for nothing', async () => {
  useDebounceTimers();
  const { requests, reloadValues } = renderSegment({ value: 'new-page' });
  changeTitle('Unsaved');
  reloadValues({ Title: 'From the server', URLSegment: 'new-page' });
  await waitThePause();
  expect(queryButton('Update URL')).toBeNull();
  expect(requests).toHaveLength(0);
});

test('a title typed back to its stored value takes the offer away', async () => {
  useDebounceTimers();
  const { requests } = renderSegment();
  changeTitle('Unsaved');
  await waitThePause();
  expect(getButton('Update URL')).toBeTruthy();
  changeTitle('About us');
  await waitThePause();
  expect(queryButton('Update URL')).toBeNull();
  expect(requests).toHaveLength(0);
});

test('Escape inside a dialog closes only the input', async () => {
  const onClosed = vi.fn();
  renderSegment({ onClosed });
  // reactstrap closes on `keyup`, and the focus moves when the input closes
  const pressEscape = () => {
    const key = { key: 'Escape', code: 'Escape', keyCode: 27 };
    fireEvent.keyDown(document.activeElement!, key);
    fireEvent.keyUp(document.activeElement!, key);
  };
  await editSegment('other');
  pressEscape();
  await waitForClosed();
  expect(readValue()).toBe('about-us');
  expect(onClosed).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toBeTruthy();
  await waitForFocus('Edit');
  pressEscape();
  expect(onClosed).toHaveBeenCalledTimes(1);
});

test('the field shows the segment decoded and the link keeps it encoded', async () => {
  renderSegment({ value: 'caf%C3%A9', answers: [suggestion('th%C3%A9')] });
  expect(readLinkText()).toBe(address('café'));
  expect(readHref()).toBe(address('caf%C3%A9'));
  await userEvent.click(getButton('Edit'));
  expect(getInput().value).toBe('café');
  await typeSegment('thé');
  await userEvent.click(getButton('OK'));
  await waitForClosed();
  expect(readValue()).toBe('thé');
  expect(readHref()).toBe(address('th%C3%A9'));
});

test('a value that is no valid encoding shows as it is', async () => {
  renderSegment({ value: '100%' });
  expect(readLinkText()).toBe(address('100%'));
  expect(readHref()).toBe(address('100%25'));
  await userEvent.click(getButton('Edit'));
  expect(getInput().value).toBe('100%');
});
