import { useEffect, useRef } from 'react';
import { useFormState } from '@silverstripe/admin';
import type { ApiRecord, RecordActionTools } from '@silverstripe/admin';
import { usePage } from '../../lib/usePage';

/** Brings the open form up to date after its page got another parent outside the form, by a drag in the tree */
export const useFollowMove = (record: ApiRecord, tools: RecordActionTools) => {
  const { isDirty } = useFormState();
  const parentId = usePage(record.ID).data?.meta.ancestors?.at(-1)?.ID ?? 0;
  const seenParentId = useRef(parentId);
  const isStale = useRef(false);

  useEffect(() => {
    if (seenParentId.current !== parentId) {
      seenParentId.current = parentId;
      // Equal after a move that the settings form saved itself. The content form holds no ParentID
      isStale.current = record.ParentID !== parentId;
      if (isStale.current && isDirty) {
        // A reload would drop the edit, so only the token is read until the form is clean
        void tools.run('follow-move', tools.refreshRecord);
      }
    }
    if (isStale.current && !isDirty) {
      isStale.current = false;
      void tools.run('follow-move', tools.reload);
    }
  });
};
