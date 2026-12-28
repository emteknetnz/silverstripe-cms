import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  _t,
  callApi,
  getApiUrl,
  Tree,
  useMutation,
  useQuery,
  useQueryClient,
} from '@silverstripe/admin';
import type { ApiRecord, MovePosition, TreeItemNode } from '@silverstripe/admin';
import { buildMoveRequest } from './buildMoveRequest';
import './PageTree.css';

type PageTreeProps = {
  sectionPath: string;
  activeId: number | null;
};

type PageMove = {
  dragged: TreeItemNode;
  target: TreeItemNode;
  position: MovePosition;
};

/** The page tree of the Pages section, opened at the active page */
const PageTree = ({ sectionPath, activeId }: PageTreeProps) => {
  const navigate = useNavigate();
  const listUrl = `${getApiUrl()}/cms/pages`;
  const segment = sectionPath.split('/').filter(Boolean).at(-1) ?? '';
  // Not under ['record'], because a refetch of that key resets an edited form
  const activePage = useQuery({
    queryKey: ['pagetree', 'record', activeId],
    queryFn: () => callApi<ApiRecord>('GET', `${listUrl}/${activeId}`),
    enabled: activeId !== null,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: Infinity,
  });
  const queryClient = useQueryClient();
  const move = useMutation({
    mutationFn: ({ dragged, target, position }: PageMove) =>
      callApi<ApiRecord>('POST', `${listUrl}/${dragged.id}:move`, {
        body: buildMoveRequest(target, position),
      }),
    // Every branch, because `hasChildren` of a parent can change in a branch that the move did not touch
    // Not returned, because the mutation would hold back its error until the branches are read
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['pagetree'] });
    },
  });
  const isReady = activeId === null || !activePage.isPending;
  // Latched, because a remount of the tree closes the branches that the user opened
  const [isShown, setShown] = useState(isReady);
  if (isReady && !isShown) {
    setShown(true);
  }

  return (
    <div className="page-tree">
      {move.error && <p role="alert">{move.error.message}</p>}
      {isShown && (
        <Tree
          listUrl={listUrl}
          label={_t('CMS.PAGE_TREE', 'Page tree')}
          queryKeyPrefix={['pagetree']}
          activeId={activeId}
          ancestors={activePage.data?.meta.ancestors?.map(({ ID }) => ID)}
          onAction={(item) => navigate(`/${segment}/edit/${item.ID}`)}
          onMove={(dragged, target, position) => move.mutate({ dragged, target, position })}
        />
      )}
    </div>
  );
};

export default PageTree;
