import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react';
import type { ApiRecord, RecordActionTools } from '@silverstripe/admin';
import { usePage } from '../../lib/usePage';

/** The time of the shared read's answer that was there when the form opened */
export const OpenedAtContext = createContext(0);

// The facts of a page that a change from beside the form can alter and that the form shows
const readFacts = ({ meta }: ApiRecord) =>
  JSON.stringify([
    meta.status,
    meta.versioned?.liveVersion,
    meta.page?.previewUrl,
    meta.ancestors?.map(({ ID }) => ID),
  ]);

/** Reads the open form again when a new answer of the shared read differs from its record */
export const useFollowMove = (record: ApiRecord, tools: RecordActionTools, isBusy: boolean) => {
  const { data: page, dataUpdatedAt } = usePage(record.ID);
  const seenAt = useRef(useContext(OpenedAtContext));
  const latestRecord = useRef(record);
  useLayoutEffect(() => {
    latestRecord.current = record;
  });

  useEffect(() => {
    // A save or an action reads the form itself, so the answer waits until it has ended
    if (isBusy || page === undefined || page === null || seenAt.current === dataUpdatedAt) {
      return undefined;
    }
    // TanStack Query renders the record that an action has just read one timer after its write
    const timer = setTimeout(() => {
      seenAt.current = dataUpdatedAt;
      if (readFacts(page) !== readFacts(latestRecord.current)) {
        void tools.run('follow-move', tools.refreshRecord);
      }
    });
    return () => clearTimeout(timer);
  });
};
