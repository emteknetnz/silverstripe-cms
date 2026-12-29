/* eslint-disable no-restricted-syntax -- test text, not a user-facing string */
import { act, render, screen, within } from '@testing-library/react';
import type { FieldProps } from '@silverstripe/admin';
import type { ComponentType } from 'react';
import { vi } from 'vitest';
import { readFixture } from '../../../../../admin/client/src/contract/tests/readFixture';
import type { FormSchemaAnswer } from '../../../../../admin/client/src/contract/types';
import { FormStateProvider } from '../../../../../admin/client/src/lib/form/FormStateProvider';
import { useField, useFormValues } from '../../../../../admin/client/src/lib/form/hooks';
import { DirtyRegistryProvider } from '../../../../../admin/client/src/lib/form/dirty';
import { loadModule } from '../../../../../admin/client/src/lib/modules/moduleLoader';
import ApiTreePicker from '../../../../../admin/client/src/fields/ApiTreePicker';
import { FormFieldHolder } from '../../../../../admin/client/src/containers/AdminShell/form/FormFieldHolder';
import { QueryHost } from '../../../../../admin/client/src/containers/AdminShell/form/tests/formHarness';
import { ModalHost } from '../../../../../admin/client/src/containers/AdminShell/ModalHost';
import RecordlessForm from '../../../../../admin/client/src/containers/AdminShell/RecordlessForm';
import { openModal } from '../../../../../admin/client/src/containers/AdminShell/services';
import { seedFieldFiles } from '../../../../../admin/client/src/containers/AdminShell/tests/recordHarness';
import { getFixtureField } from '../../../../../admin/client/src/fields/tests/fixtureField';
import { json } from '../../../../../admin/client/src/esm/tests/shellHarness';
import { stubRoutes, type Route } from '../../components/PageTree/tests/pageTreeHarness';
import AnchorSelectorField from '../AnchorSelectorField';

const SCHEMA_PATH = '/site/admin/api/admin/forms/editor-anchor-link/schema';
const VALIDATE_PATH = '/site/admin/api/admin/forms/editor-anchor-link:validate';
const FIELD_URL = '/_resources/test/fields/AnchorSelectorField.js';

export const FIELD = getFixtureField('Anchor', 'form-schema.editor-anchor-link').field;

export type Unsaved = { pageId: number; anchors: string[] };
export type Values = { PageID: number | string | null; Anchor: string };
type Reply = () => Response | Promise<Response>;

export const anchorsPath = (page: number) => `/site/admin/api/cms/pages/${page}/anchors`;

export const anchors =
  (...items: string[]): Reply =>
  () =>
    json(200, { items });

/** The anchors read of one page. The last reply answers every read after it */
export const anchorsRoute = (page: number, ...replies: Reply[]): Route => {
  let count = 0;
  return [
    { method: 'GET', path: anchorsPath(page), query: {} },
    () => replies[Math.min(count++, replies.length - 1)](),
  ];
};

/** A reply that waits until `release()` is called with the anchors */
export const waitingAnchors = () => {
  let resolve: (response: Response) => void = () => {};
  const pending = new Promise<Response>((done) => {
    resolve = done;
  });
  return {
    reply: () => pending,
    release: (...items: string[]) => resolve(json(200, { items })),
  };
};

export type Options = {
  values?: Partial<Values>;
  unsaved?: Unsaved;
  isShown?: boolean;
  /** Props that win over those the form gives the field */
  overrides?: Partial<FieldProps>;
};

const Anchor = ({ options }: { options: Options }) => {
  const anchor = useField('Anchor');
  const { title } = getFixtureField('Anchor', 'form-schema.editor-anchor-link');
  return (
    <FormFieldHolder id={FIELD.id} title={title} description={null} message={anchor.error}>
      {(describedBy) => (
        <AnchorSelectorField
          {...FIELD}
          data={{ maxlength: null, ...(options.unsaved ? { unsaved: options.unsaved } : {}) }}
          value={anchor.value}
          onChange={anchor.onChange}
          onBlur={anchor.onBlur}
          message={anchor.error}
          describedBy={describedBy}
          {...options.overrides}
        />
      )}
    </FormFieldHolder>
  );
};

const pageLabel = (id: number) => `Page ${id}`;

const PageChoice = () => {
  const page = useField('PageID');
  return (
    <>
      {[0, 6, 7].map((id) => (
        <button key={id} type="button" onClick={() => page.onChange(id)}>
          {pageLabel(id)}
        </button>
      ))}
    </>
  );
};

const Probe = () => {
  const { Anchor: value } = useFormValues();
  return <output aria-label="Current anchor">{JSON.stringify(value)}</output>;
};

export const renderAnchor = (routes: Route[], options: Options = {}) => {
  const requests = stubRoutes(routes);
  const toDefaults = (values: Partial<Values> = {}): Values => ({
    PageID: 6,
    Anchor: '',
    ...values,
  });
  let current = { isShown: true, ...options };
  let defaults = toDefaults(options.values);
  const host = () => (
    <QueryHost>
      <FormStateProvider defaultValues={defaults} onSubmit={() => Promise.resolve(undefined)}>
        <PageChoice />
        {current.isShown ? <Anchor options={current} /> : null}
        <Probe />
      </FormStateProvider>
    </QueryHost>
  );
  const view = render(host());
  return {
    requests,
    rerender: (patch: Options) => {
      current = { ...current, ...patch };
      if (patch.values) {
        defaults = toDefaults(patch.values);
      }
      view.rerender(host());
    },
  };
};

export const getInput = () => screen.getByLabelText<HTMLInputElement>('Anchor');

export const getCombobox = () => screen.getByRole<HTMLInputElement>('combobox', { name: 'Anchor' });

/** The anchors that the `datalist` of the input suggests, in their order */
export const readOffered = (input: HTMLInputElement = getInput()): string[] => {
  const id = input.getAttribute('list');
  const list = id === null ? null : document.getElementById(id);
  if (!(list instanceof HTMLDataListElement)) {
    return [];
  }
  return Array.from(list.querySelectorAll('option'), (option) => option.value);
};

export const readFormAnchor = (): unknown =>
  JSON.parse(screen.getByRole('status', { name: 'Current anchor' }).textContent ?? 'null');

/** Lets every answer that is ready reach the component */
export const settle = (release: () => void = () => {}) =>
  act(async () => {
    release();
    await new Promise((done) => setTimeout(done, 20));
  });

type DialogProps = {
  onClose: () => void;
  onSubmit: (values: Record<string, unknown>) => void;
  unsaved: Unsaved;
};

const AnchorDialog = ({ onClose, onSubmit, unsaved }: DialogProps) => (
  <RecordlessForm
    name="editor-anchor-link"
    submitLabel="Insert link"
    fieldData={{ Anchor: { unsaved } }}
    onSubmit={onSubmit}
    onCancel={onClose}
  />
);

const DialogHost = () => (
  <QueryHost>
    <DirtyRegistryProvider>
      <ModalHost />
    </DirtyRegistryProvider>
  </QueryHost>
);

const anchorSchema = (): FormSchemaAnswer => {
  const schema = structuredClone(readFixture<FormSchemaAnswer>('form-schema.editor-anchor-link'));
  schema.schema.fields.forEach((field) => {
    if (field.name === 'Anchor') {
      Object.assign(field, { componentFile: FIELD_URL });
    }
  });
  schema.state.fields.forEach((entry) => {
    if (entry.name === 'PageID') {
      Object.assign(entry, { value: 6 });
    }
  });
  return schema;
};

/** The anchor link form of the server in a dialog, on page 6, which has the anchor `first` */
export const openAnchorDialog = async () => {
  const schema = anchorSchema();
  const put = (url: string, component: ComponentType<FieldProps>) =>
    loadModule(url, () => Promise.resolve({ default: component }));
  await put(FIELD_URL, AnchorSelectorField);
  const picker = schema.schema.fields.find((field) => field.name === 'PageID')?.componentFile;
  await put(picker ?? '', ApiTreePicker);
  await seedFieldFiles(schema);
  const requests = stubRoutes([
    [{ method: 'GET', path: SCHEMA_PATH, query: {} }, () => json(200, schema)],
    anchorsRoute(6, anchors('first')),
    [
      { method: 'POST', path: VALIDATE_PATH, query: {} },
      () =>
        json(200, {
          values: { PageID: 6, Anchor: 'draft', Description: '', TargetBlank: null },
        }),
    ],
  ]);
  render(<DialogHost />);
  const onSubmit = vi.fn();
  let closed!: Promise<void>;
  act(() => {
    closed = openModal(
      AnchorDialog,
      { onSubmit, unsaved: { pageId: 6, anchors: ['draft'] } },
      { title: 'Anchor on a page' },
    );
  });
  const dialog = await screen.findByRole('dialog', { name: 'Anchor on a page' }, { timeout: 100 });
  // Inside act(), where React does not hold back the reveal of a lazy field component
  await settle();
  const input = within(dialog).getByRole<HTMLInputElement>('combobox', { name: 'Anchor' });
  return { closed, dialog, input, onSubmit, requests };
};
