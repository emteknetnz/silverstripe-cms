import { getApiUrl, useQueryClient, useRecordOperations } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { useReloadPreview } from '../PagePreview/previewReload';

/** The operations of a page, with what they change in the tree and the preview */
export const usePageOperations = (record: ApiRecord) => {
  const queryClient = useQueryClient();
  const reloadPreview = useReloadPreview();

  const onChanged = (name: string) => {
    if (name === 'archive') {
      // The page is still mounted, and its address now answers 404: mark its read old, but do not send it
      const queryKey = ['pagetree', 'record', record.ID];
      void queryClient.invalidateQueries({ queryKey, refetchType: 'none' });
      void queryClient.invalidateQueries({
        queryKey: ['pagetree'],
        predicate: (query) => query.queryKey[2] !== record.ID || query.queryKey[1] !== 'record',
      });
    } else {
      const reread = queryClient.invalidateQueries({ queryKey: ['pagetree'] });
      // A duplicate changes nothing on this page
      if (name !== 'duplicate') {
        void reread.then(reloadPreview);
      }
    }
  };

  return useRecordOperations({ record, listUrl: `${getApiUrl()}/cms/pages`, onChanged });
};
