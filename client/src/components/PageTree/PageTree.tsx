import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { _t, callApi, getApiUrl, Tree, useMutation, useQueryClient } from '@silverstripe/admin';
import type { ApiRecord, MovePosition, TreeItemNode } from '@silverstripe/admin';
import { sectionRoute } from '../../lib/sectionRoute';
import { usePage } from '../../lib/usePage';
import { buildMoveRequest } from './buildMoveRequest';
import './PageTree.css';

type PageTreeProps = {
  sectionPath: string;
  activeId: number | null;
  /** The query that a link to a page carries, such as the preview mode */
  linkQuery?: string;
};

type PageMove = {
  dragged: TreeItemNode;
  target: TreeItemNode;
  position: MovePosition;
};

/** The page tree of the Pages section, opened at the active page */
const PageTree = ({ sectionPath, activeId, linkQuery = '' }: PageTreeProps) => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const listUrl = `${getApiUrl()}/cms/pages`;
  const route = sectionRoute(sectionPath);
  const activePage = usePage(activeId);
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
      void queryClient.invalidateQueries({ queryKey: ['list', listUrl] });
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
          onAction={(item) => {
            const path = `${route}/edit/${item.ID}`;
            // The router does not see a change of the mode, so this would count as leaving the form
            if (path !== pathname) {
              navigate(`${path}${linkQuery}`);
            }
          }}
          onMove={(dragged, target, position) => move.mutate({ dragged, target, position })}
        />
      )}
    </div>
  );
};

export default PageTree;
