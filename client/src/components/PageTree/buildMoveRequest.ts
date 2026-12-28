import type { MovePosition, TreeItemNode } from '@silverstripe/admin';

/** The body of `POST pages/{id}:move` for a drop, where `After` 0 means first among the children of `ParentID` */
export const buildMoveRequest = (
  target: TreeItemNode,
  position: MovePosition,
): { ParentID: number; After: number } => {
  if (position === 'inside') {
    return { ParentID: target.id, After: 0 };
  }
  // The tree reports `before` only for the first item of a branch
  return { ParentID: target.parentId, After: position === 'after' ? target.id : 0 };
};
