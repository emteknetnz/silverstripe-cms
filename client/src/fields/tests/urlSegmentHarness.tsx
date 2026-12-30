/* eslint-disable no-restricted-syntax -- test text, not a user-facing string */
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FormEvent, ReactNode } from 'react';
import { vi } from 'vitest';
import type { Helper } from '../../../../../admin/client/src/contract/types';
import { FormStateProvider } from '../../../../../admin/client/src/lib/form/FormStateProvider';
import {
  useField,
  useFormState,
  useFormValues,
} from '../../../../../admin/client/src/lib/form/hooks';
import Modal from '../../../../../admin/client/src/components/Modal/Modal';
import { FormFieldHolder } from '../../../../../admin/client/src/containers/AdminShell/form/FormFieldHolder';
import { QueryHost } from '../../../../../admin/client/src/containers/AdminShell/form/tests/formHarness';
import { ModalHost } from '../../../../../admin/client/src/containers/AdminShell/ModalHost';
import { getFixtureField } from '../../../../../admin/client/src/fields/tests/fixtureField';
import { json } from '../../../../../admin/client/src/esm/tests/shellHarness';
import { stubRoutes, type Route } from '../../components/PageTree/tests/pageTreeHarness';
import SiteTreeURLSegmentField from '../SiteTreeURLSegmentField';

const SUGGEST = '/site/admin/api/cms/pages:suggest-url-segment';
const HELPER: Helper = {
  kind: 'url-segment',
  resource: 'cms/pages',
  operation: 'suggest-url-segment',
  id: 15,
  parent: 6,
};
const SEGMENT = {
  prefix: 'https://example.com/',
  suffix: '?stage=Stage',
  defaultUrl: 'new-page',
  isPublished: false,
  isHomePage: false,
};

export type Values = { Title: string; URLSegment: string };

type Options = {
  value?: string;
  helper?: Helper;
  segment?: Partial<typeof SEGMENT>;
  description?: string;
  readOnly?: boolean;
  /** One for each request, in order. The last one answers every request after it */
  answers?: (() => Response | Promise<Response>)[];
  onClosed?: () => void;
};

export const suggestion = (URLSegment: string) => () => json(200, { URLSegment });

/** An answer that waits until `resolve()` is called */
export const createWaitingAnswer = (URLSegment: string) => {
  let release: (response: Response) => void = () => {};
  const promise = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => promise, resolve: () => release(json(200, { URLSegment })) };
};

const TitleInput = () => {
  const title = useField('Title');
  return (
    <input
      aria-label="Page name"
      value={typeof title.value === 'string' ? title.value : ''}
      onChange={(event) => title.onChange(event.target.value)}
    />
  );
};

const Segment = ({ options }: { options: Options }) => {
  const segment = useField('URLSegment');
  const { field, title } = getFixtureField('URLSegment', 'form-schema.page-content');
  const description = options.description ?? null;
  return (
    <FormFieldHolder id={field.id} title={title} description={description} message={segment.error}>
      {(describedBy) => (
        <SiteTreeURLSegmentField
          {...field}
          description={description}
          data={{
            helper: options.helper ?? HELPER,
            segment: { ...SEGMENT, ...options.segment },
          }}
          value={segment.value}
          onChange={segment.onChange}
          onBlur={segment.onBlur}
          message={segment.error}
          readOnly={options.readOnly ?? false}
          describedBy={describedBy}
        />
      )}
    </FormFieldHolder>
  );
};

const Probe = () => {
  const { URLSegment } = useFormValues();
  return <output aria-label="Current segment">{String(URLSegment)}</output>;
};

/** Hands the test the form's `reset`, which a Reload calls before it puts the new values in */
const ResetProbe = ({ onReset }: { onReset: (reset: (values: Values) => void) => void }) => {
  onReset(useFormState().reset);
  return null;
};

const Frame = ({ onClosed, children }: { onClosed?: () => void; children: ReactNode }) =>
  onClosed ? (
    <Modal isOpen fade={false} title="Page settings" onClosed={onClosed}>
      {children}
    </Modal>
  ) : (
    children
  );

export const renderSegment = (options: Options = {}) => {
  const { answers = [suggestion('suggested')] } = options;
  let count = 0;
  const route: Route = [
    { method: 'POST', path: SUGGEST, query: {} },
    () => answers[Math.min(count++, answers.length - 1)](),
  ];
  const requests = stubRoutes([route]);
  const onSubmit = vi.fn((event: FormEvent) => event.preventDefault());
  const noSave = () => Promise.resolve(undefined);
  let reset: (values: Values) => void = () => {};
  const host = (defaultValues: Values) => (
    <QueryHost>
      <FormStateProvider defaultValues={defaultValues} onSubmit={noSave}>
        <Frame onClosed={options.onClosed}>
          {/* Outside the form, because a second text input stops the submit on Enter */}
          <TitleInput />
          <form onSubmit={onSubmit}>
            <Segment options={options} />
            <Probe />
            <ResetProbe
              onReset={(next) => {
                reset = next;
              }}
            />
          </form>
        </Frame>
      </FormStateProvider>
      <ModalHost />
    </QueryHost>
  );
  const view = render(host({ Title: 'About us', URLSegment: options.value ?? 'about-us' }));
  return {
    requests,
    onSubmit,
    renderValues: (values: Values) => view.rerender(host(values)),
    reloadValues: (values: Values) => {
      act(() => reset(values));
      view.rerender(host(values));
    },
  };
};

export const readValue = () => screen.getByRole('status', { name: 'Current segment' }).textContent;

export const getButton = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
export const queryButton = (name: string) => screen.queryByRole('button', { name });
export const getInput = () =>
  screen.getByRole<HTMLInputElement>('textbox', { name: 'URL segment' });
export const queryInput = () => screen.queryByRole('textbox', { name: 'URL segment' });
export const readLinkText = () => screen.getByRole('link').textContent;
export const readHref = () => screen.getByRole('link').getAttribute('href');

export const typeSegment = async (text: string) => {
  await userEvent.clear(getInput());
  if (text !== '') {
    await userEvent.type(getInput(), text);
  }
};

/** Clicks "Edit", then types the text in place of the old one */
export const editSegment = async (text: string) => {
  await userEvent.click(getButton('Edit'));
  await typeSegment(text);
};

export const useDebounceTimers = () =>
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });

export const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

export const changeTitle = (title: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: 'Page name' }), {
    target: { value: title },
  });

/** Lets the pause after a title change end, and the request answer */
export const waitThePause = () => advance(600);

/** Lets an answer reach the component */
export const flush = (resolve: () => void) =>
  act(async () => {
    resolve();
    await new Promise((done) => setTimeout(done, 20));
  });
