import {
  callApi,
  getApiUrl,
  inject,
  openConfirm,
  toast,
  useFormState,
  useQueryClient,
} from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { useReloadPreview } from '../PagePreview/previewReload';

/** What the actions of a page share: the question before an operation, the operation and its notice */
export const usePageOperations = (record: ApiRecord) => {
  const queryClient = useQueryClient();
  const { setErrors } = useFormState();
  const reloadPreview = useReloadPreview();
  const listUrl = `${getApiUrl()}/cms/pages`;

  const isConfirmed = async (
    name: string,
    label: string,
    options?: { message?: string; isDangerous?: boolean },
  ) => {
    const message = options?.message ?? record.meta.confirm?.[name];
    return (
      message === undefined ||
      openConfirm({ ...options, title: label, message, confirmLabel: label })
    );
  };

  const runOperation = async <T = ApiRecord>(name: string, body: Record<string, unknown> = {}) => {
    // The message of an earlier refusal must not stand beside the notice of this attempt
    setErrors([]);
    // The API refuses a POST with no JSON body
    const answer = await callApi<T>('POST', `${listUrl}/${record.ID}:${name}`, { body });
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
    void queryClient.invalidateQueries({ queryKey: ['list', listUrl] });
    return answer;
  };

  /** Shows a notice that names the type and the title of a page */
  const notify = (template: string, { meta }: ApiRecord) => {
    toast(inject(template, { name: meta.typeTitle ?? '', title: meta.title ?? '' }));
  };

  return { isConfirmed, runOperation, notify };
};
