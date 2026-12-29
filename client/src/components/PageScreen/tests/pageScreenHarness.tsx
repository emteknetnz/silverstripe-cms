import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route as RouterRoute, Routes, useParams } from 'react-router-dom';
import { ApiRootContext } from '../../../../../../admin/client/src/containers/AdminShell/ApiRootContext';
import {
  QueryHost,
  fieldImporter,
} from '../../../../../../admin/client/src/containers/AdminShell/form/tests/formHarness';
import { collectFiles } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordFixtures';
import { createList } from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { ToastsProvider } from '../../../../../../admin/client/src/containers/ToastsContainer/ToastsContainer';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import type {
  ApiRecord,
  ApiRoot,
  FormSchemaAnswer,
} from '../../../../../../admin/client/src/contract/types';
import { DirtyRegistryProvider } from '../../../../../../admin/client/src/lib/form/dirty';
import { loadModule } from '../../../../../../admin/client/src/lib/modules/moduleLoader';
import PagesSection from '../../../sections/PagesSection';
import {
  SECTION_PATH,
  answerWith,
  record,
  root,
  type Request,
  type Route,
} from '../../PageTree/tests/pageTreeHarness';

const CONTENT_SCHEMA = readFixture<FormSchemaAnswer>('form-schema.page-content');
const SETTINGS_SCHEMA = readFixture<FormSchemaAnswer>('form-schema.page-settings');
/** The API root that the shell gives the section */
export const API_ROOT = readFixture<ApiRoot>('api-root.shell');

type PageOptions = {
  id?: number;
  title?: string;
  typeTitle?: string;
  ancestors?: { ID: number; Title: string }[];
  extensions?: string[];
  canEdit?: boolean;
};

const createFrom = (
  name: string,
  {
    id = 15,
    title = 'About us',
    typeTitle = 'Landing page',
    ancestors = [],
    extensions = [],
    canEdit = true,
  }: PageOptions,
): ApiRecord => {
  const recorded = readFixture<ApiRecord>(name);
  return {
    ...recorded,
    ID: id,
    meta: {
      ...recorded.meta,
      title,
      typeTitle,
      ancestors,
      extensions,
      etag: '"p1"',
      can: { ...recorded.meta.can, edit: canEdit },
    },
  };
};

export const createPage = (options: PageOptions = {}): ApiRecord => ({
  ...createFrom('record.page-published', options),
  Title: options.title ?? 'About us',
});

export const createSettings = (options: PageOptions = {}): ApiRecord =>
  createFrom('record.page-settings', options);

const withTitle = (source: FormSchemaAnswer, title: string): FormSchemaAnswer => {
  const copy = structuredClone(source);
  copy.state.fields.forEach((entry) => {
    if (entry.name === 'Title') {
      entry.value = title;
    }
  });
  return { ...copy, etag: '"p1"' };
};

export const contentSchema = (title = 'About us') => withTitle(CONTENT_SCHEMA, title);
export const settingsSchema = () => ({ ...SETTINGS_SCHEMA, etag: '"p1"' });

const VARIANT = { variant: 'settings' };

export const schemaRequest = (id: number): Request => ({
  method: 'GET',
  path: `${record(id).path}/schema`,
  query: {},
});
export const settingsRequest = (id: number): Request => ({ ...record(id), query: VARIANT });
export const settingsSchemaRequest = (id: number): Request => ({
  ...schemaRequest(id),
  query: VARIANT,
});
export const patchRequest = (id: number, query: Record<string, string> = {}): Request => ({
  method: 'PATCH',
  path: record(id).path,
  query,
});

/** The reads of both forms of a page, and of a tree that opens at a root page */
export const pageRoutes = (options: PageOptions = {}): Route[] => {
  const id = options.id ?? 15;
  return [
    [record(id), answerWith(createPage(options))],
    [schemaRequest(id), answerWith(contentSchema(options.title))],
    [settingsRequest(id), answerWith(createSettings(options))],
    [settingsSchemaRequest(id), answerWith(settingsSchema())],
    [root({ at: String(id) }), answerWith(createList([15]))],
    [root(), answerWith(createList([15]))],
  ];
};

const emptyImporter = () => Promise.resolve({ default: () => null });

/** Puts the field and slot files of both page forms in the module cache */
export const seedPageFiles = async () => {
  const urls = [CONTENT_SCHEMA, SETTINGS_SCHEMA].flatMap((answer) =>
    collectFiles(answer.schema.fields),
  );
  await Promise.all(
    urls.map((url) =>
      loadModule(
        url,
        /(Api(Tree|Multi)Picker|SiteTreeURLSegmentField|HtmlEditorField)\.js/.test(url)
          ? emptyImporter
          : fieldImporter,
      ),
    ),
  );
  await Promise.all(
    (createPage().meta.slots?.['form-top'] ?? []).map((url) => loadModule(url, emptyImporter)),
  );
};

const resources = [{ name: 'pages', title: 'Pages', singular: 'Page', module: 'cms' }];

/** The section as a route renders it, with `view` and `id` from the URL */
export const Host = () => {
  const [view = null, id = null] = (useParams()['*'] ?? '')
    .split('/')
    .filter((segment) => segment !== '');
  return (
    <PagesSection
      section={{ title: 'Site pages' }}
      resources={resources}
      sectionPath={SECTION_PATH}
      view={view}
      id={id}
    />
  );
};

/**
 * Renders the section under a route, so that it stays mounted while the URL changes.
 * `extra` renders beside it, with the same query client and notices.
 */
export const renderPage = (path: string, { extra }: { extra?: ReactNode } = {}) =>
  render(
    <ApiRootContext.Provider value={API_ROOT}>
      <QueryHost>
        <ToastsProvider>
          <DirtyRegistryProvider>
            <MemoryRouter
              basename="/site/admin"
              initialEntries={[`/site/admin/site-pages/${path}`]}
              future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
            >
              <Routes>
                <RouterRoute path="/site-pages/*" element={<Host />} />
              </Routes>
            </MemoryRouter>
          </DirtyRegistryProvider>
          {extra}
        </ToastsProvider>
      </QueryHost>
    </ApiRootContext.Provider>,
  );

export const readHeadings = () =>
  screen.queryAllByRole('heading', { level: 1 }).map((heading) => heading.textContent);

export const findHeading = (name: string) => screen.findByRole('heading', { level: 1, name });

export const findPageName = () =>
  screen.findByRole<HTMLInputElement>('textbox', { name: 'Page name' });

export const readLinks = (landmark: string) =>
  within(screen.getByRole('navigation', { name: landmark }))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);
