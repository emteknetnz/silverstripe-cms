import { callApi, getApiUrl, useQuery } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';

/** The read of a page that the tree and the page screen share, so they send one request */
export const usePage = (id: number | null) =>
  // Not under ['record'], because a refetch of that key resets an edited form
  useQuery({
    queryKey: ['pagetree', 'record', id],
    queryFn: () => callApi<ApiRecord>('GET', `${getApiUrl()}/cms/pages/${id}`),
    enabled: id !== null,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: Infinity,
  });
