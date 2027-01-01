import { createContext, useContext } from 'react';
import { useFollowRecord } from '@silverstripe/admin';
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
  useFollowRecord({
    record,
    tools,
    isBusy,
    latest: page,
    latestAt: dataUpdatedAt,
    openedAt: useContext(OpenedAtContext),
    readFacts,
  });
};
