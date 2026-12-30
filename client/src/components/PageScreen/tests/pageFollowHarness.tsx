import userEvent from '@testing-library/user-event';
import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { collectFiles } from '../../../../../../admin/client/src/containers/AdminShell/tests/recordFixtures';
import {
  createList,
  findItem,
  mockProperty,
  mockSize,
  restoreProperties,
  drag,
  getItem,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import type { ApiRecord, FormField } from '../../../../../../admin/client/src/contract/types';
import { flush, json } from '../../../../../../admin/client/src/esm/tests/shellHarness';
import { loadModule } from '../../../../../../admin/client/src/lib/modules/moduleLoader';
import {
  children,
  move,
  root,
  type Request,
  type Route,
} from '../../PageTree/tests/pageTreeHarness';
import {
  ENABLED,
  getButton,
  readState,
  serveState,
  type Server,
  type View,
} from './pageActionsHarness';
import {
  contentSchema,
  findPageName,
  readLinks,
  schemaRequest,
  seedPageFiles,
  settingsSchemaRequest,
} from './pageScreenHarness';
import SiteTreeURLSegmentField from '../../../fields/SiteTreeURLSegmentField';

export const PAGE_7 = { ID: 7, Title: 'Page 7' };

/** The page files, with the real URL segment field: the module cache keeps the first load of a file */
export const seedFollowFiles = async () => {
  const url = collectFiles(contentSchema().schema.fields).find((file) =>
    /SiteTreeURLSegmentField\.js/.test(file),
  );
  await loadModule(url!, () => Promise.resolve({ default: SiteTreeURLSegmentField }));
  await seedPageFiles();
};

export const changeRecord = (record: ApiRecord, meta: Partial<ApiRecord['meta']>): ApiRecord => ({
  ...record,
  meta: { ...record.meta, ...meta },
});

/** Changes both records, and gives both records and both schemas a new token */
export const changePage = (server: Server, meta: Partial<ApiRecord['meta']>, token = '"p2"') => {
  server.content = changeRecord(server.content, { ...meta, etag: token });
  server.settings = changeRecord(server.settings, { ...meta, etag: token });
  server.contentSchema = { ...server.contentSchema, etag: token };
  server.settingsSchema = { ...server.settingsSchema, etag: token };
};

export const markModified = (server: Server) => changePage(server, { status: 'modified' });

export const changePreviewUrl = (record: ApiRecord, previewUrl: string) =>
  changeRecord(record, { page: { ...record.meta.page!, previewUrl } });

const findField = (fields: FormField[], name: string): FormField | undefined =>
  fields
    .flatMap((field) => [field, findField(field.children ?? [], name)])
    .find((field) => field?.name === name);

export const setPrefix = (server: Server, prefix: string) => {
  const schema = structuredClone(server.contentSchema);
  const { data } = findField(schema.schema.fields, 'URLSegment')!;
  data.segment = { ...Object(data.segment), prefix };
  server.contentSchema = schema;
};

export const setStoredTitle = (server: Server, title: string) => {
  const schema = structuredClone(server.contentSchema);
  schema.state.fields.find((entry) => entry.name === 'Title')!.value = title;
  server.contentSchema = schema;
};

/**
 * A route whose next answer after `arm()` waits for `release()`. The body is read when the request
 * comes, not when it is released.
 */
export const createHold = (request: Request, readBody: () => unknown) => {
  let isArmed = false;
  let isSent = false;
  let release = () => {};
  const route: Route = [
    request,
    () => {
      const body = readBody();
      if (!isArmed) {
        return json(200, body);
      }
      isArmed = false;
      isSent = true;
      return new Promise<Response>((resolve) => {
        release = () => resolve(json(200, body));
      });
    },
  ];
  return {
    route,
    arm: () => {
      isArmed = true;
    },
    isSent: () => isSent,
    release: () => release(),
  };
};

export const countOf = (requests: Request[], { method, path, query }: Request) =>
  requests.filter(
    (request) =>
      request.method === method &&
      request.path === path &&
      JSON.stringify(request.query) === JSON.stringify(query),
  ).length;

export const readHrefs = () =>
  screen.queryAllByRole('link').map((link) => link.getAttribute('href') ?? '');

export const readCrumbs = () => readLinks('Breadcrumb').map(([text]) => text);

export const waitForCrumbs = (...titles: string[]) =>
  waitFor(() => expect(readCrumbs()).toEqual(['Site pages', ...titles]));

export const clickInNav = (nav: string, name: string) =>
  within(screen.getByRole('navigation', { name: nav })).getByRole('link', { name });

export const dragPage = async (from: number, to: number, clientY: number) => {
  await findItem(`Page ${to}`);
  await drag(getItem(`Page ${from}`), getItem(`Page ${to}`), clientY);
};

/** The published page 15 beside the pages 7 and 8, with the move of one page changing the server */
export const servePages = (ids: number[] = [15, 7]) => {
  const server = serveState('published');
  server.tree = createList(ids);
  return server;
};

/** A route for the move of page `id`, which answers the content record after `change` */
export const moveRoute = (server: Server, id: number, change: () => void): Route => [
  move(id),
  () => {
    change();
    return json(200, server.content);
  },
];

/** Routes for the lists under the pages 7 and 8, which `read` gives for the state of the server */
export const listRoutes = (server: Server, read: (parent: number) => number[]): Route[] => [
  ...[7, 8].flatMap((id): Route[] => {
    const answer = () => json(200, createList(read(id)));
    return [
      [children(id), answer],
      [children(id, { at: '15' }), answer],
      [root({ at: String(id) }), () => json(200, server.tree)],
    ];
  }),
];

export const settle = async (read: () => void) => {
  await waitFor(read);
  await flush();
};

/** The setup of both files of page follow tests */
export const setUpPageFollow = () => {
  let documentLang = '';
  beforeEach(async () => {
    mockSize(20000);
    mockProperty('getBoundingClientRect', {
      value: () => ({ top: 0, left: 0, width: 800, height: 100, right: 800, bottom: 100 }),
    });
    documentLang = document.documentElement.lang;
    document.documentElement.lang = 'en';
    await seedFollowFiles();
  });
  afterEach(() => {
    cleanup();
    restoreProperties();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.documentElement.lang = documentLang;
  });
};

export const link = (path: string) => `http://localhost/${path}contact?stage=Stage`;

export const schemaOf = (view: View) =>
  view === 'edit' ? schemaRequest(15) : settingsSchemaRequest(15);

export const expectUsable = (name: string) => expect(readState(getButton(name))).toEqual(ENABLED);

export const readPageName = () =>
  screen.getByRole<HTMLInputElement>('textbox', { name: 'Page name' }).value;

export const typePageName = async (value: string) => {
  const input = await findPageName();
  await userEvent.clear(input);
  await userEvent.type(input, value);
};

/** Page 15 before page 7. Its move reorders them and makes it modified */
export const serveReorder = () => {
  const server = servePages();
  const move = moveRoute(server, 15, () => {
    markModified(server);
    server.tree = createList([7, 15]);
  });
  return { server, move };
};
