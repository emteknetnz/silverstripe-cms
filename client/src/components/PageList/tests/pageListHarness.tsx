import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import {
  createList,
  mockSize,
  restoreProperties,
} from '../../../../../../admin/client/src/containers/AdminShell/tree/tests/treeHarness';
import { readFixture } from '../../../../../../admin/client/src/contract/tests/readFixture';
import type { LightItem, PagedList } from '../../../../../../admin/client/src/contract/types';
import { P } from '../../AddPage/tests/addPageHarness';
import { createPage } from '../../PageScreen/tests/pageScreenHarness';
import {
  answerWith,
  record,
  root,
  stubRoutes,
  type Request,
  type Route,
} from '../../PageTree/tests/pageTreeHarness';

export const S = '/site/admin/site-pages';

/** The address of the section as the router gives it to `readLocation()`, with no basename */
export const L = '/site-pages';

/** The setup and cleanup that every test of the list view needs */
export const setUpListTests = () => {
  let lang = '';
  beforeEach(() => {
    mockSize(20000);
    document.title = '';
    lang = document.documentElement.lang;
    document.documentElement.lang = 'en';
  });
  afterEach(() => {
    cleanup();
    restoreProperties();
    vi.unstubAllGlobals();
    document.documentElement.lang = lang;
  });
};

export const listRequest = (query: Record<string, string>): Request => ({
  method: 'GET',
  path: P,
  query: { limit: '20', offset: '0', ...query },
});

export const inParent = (id: number, query: Record<string, string> = {}) =>
  listRequest({ 'filter[ParentID]': String(id), ...query });

/** The requests of the list, without those of the tree */
export const readListReads = (requests: Request[]) =>
  requests.filter((request) => request.path === P && request.query.limit === '20');

type Row = {
  id: number;
  title: string;
  hasChildren?: boolean;
  status?: 'draft' | 'modified' | 'published' | 'not_localised';
  typeTitle?: string;
  canEdit?: boolean;
  lastEdited?: string;
  can?: { publish?: boolean; unpublish?: boolean; archive?: boolean };
};

/** The answer to a list read, from the recorded list */
export const rows = (items: Row[], total = items.length) => {
  const recorded = readFixture<PagedList>('paged-list.pages-list');
  const [template] = recorded.items;
  return answerWith({
    ...recorded,
    total,
    items: items.map((row): LightItem => ({
      ...template,
      ID: row.id,
      Title: row.title,
      LastEdited: row.lastEdited ?? template.LastEdited,
      meta: {
        ...template.meta,
        title: row.title,
        hasChildren: row.hasChildren ?? false,
        status: row.status ?? 'published',
        typeTitle: row.typeTitle ?? 'Page',
        can: { ...template.meta.can, edit: row.canEdit ?? true, ...row.can },
      },
    })),
  });
};

/** The record of a parent page, which gives the list its heading and its link up */
export const parentRoute = (
  id: number,
  title = `Page ${id}`,
  ancestors: { ID: number; Title: string }[] = [],
): Route => [record(id), answerWith(createPage({ id, title, ancestors }))];

/** Stubs `fetch` with the given routes and the tree's root */
export const stubList = (routes: Route[]) =>
  stubRoutes([...routes, [root(), answerWith(createList([1, 2]))]]);

export const getTable = () => screen.getByRole('table');

/** Waits for the title link of a listed page */
export const findTitle = (title: string) =>
  waitFor(() => within(getTable()).getByRole('link', { name: title }));

export const getRow = (title: string) => {
  const row = within(getTable()).getByRole('link', { name: title }).closest('tr');
  if (row === null) {
    throw new Error(`The link ${title} is in no row`);
  }
  return row;
};

export const getSearchBox = (name = 'Search') =>
  screen.getByRole<HTMLInputElement>('searchbox', { name });
