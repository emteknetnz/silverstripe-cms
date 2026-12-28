import { expect, test } from 'vitest';
import type { TreeItemNode } from '@silverstripe/admin';
import { buildMoveRequest } from '../buildMoveRequest';

const createNode = (id: number, parentId: number, level: number): TreeItemNode => ({
  id,
  title: `Page ${id}`,
  level,
  hasChildren: false,
  isExpanded: false,
  isLoading: false,
  posInSet: 1,
  setSize: 1,
  parentId,
  item: { ID: id, Title: `Page ${id}`, meta: { hasChildren: false } },
});

const rootPage = createNode(7, 0, 1);
const branchPage = createNode(21, 2, 2);

test.each([
  { place: 'inside a root page', target: rootPage, position: 'inside', ParentID: 7, After: 0 },
  { place: 'after a root page', target: rootPage, position: 'after', ParentID: 0, After: 7 },
  { place: 'before a root page', target: rootPage, position: 'before', ParentID: 0, After: 0 },
  { place: 'inside a branch page', target: branchPage, position: 'inside', ParentID: 21, After: 0 },
  { place: 'after a branch page', target: branchPage, position: 'after', ParentID: 2, After: 21 },
  { place: 'before a branch page', target: branchPage, position: 'before', ParentID: 2, After: 0 },
] as const)(
  'a drop $place gives ParentID $ParentID and After $After',
  ({ target, position, ParentID, After }) => {
    expect(buildMoveRequest(target, position)).toEqual({ ParentID, After });
  },
);
