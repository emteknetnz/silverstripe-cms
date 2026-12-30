import { Link, useSearchParams } from 'react-router-dom';
import {
  _t,
  getApiUrl,
  inject,
  ListGrid,
  StatusBadge,
  useApiRoot,
  useDocumentTitle,
} from '@silverstripe/admin';
import type { ListGridProps } from '@silverstripe/admin';
import { formatDateTime } from '../../lib/formatDateTime';
import { sectionRoute } from '../../lib/sectionRoute';
import { usePage } from '../../lib/usePage';
import { usePageBatchActions } from './usePageBatchActions';
import './PageList.css';

type PageListProps = {
  /** The parent whose children show, 0 for the pages at the root */
  parentId: number;
  sectionPath: string;
  sectionTitle: string;
};

type CellRenderer = NonNullable<ListGridProps['renderCell']>;

/** The badge of a status, none for a published page, as in the tree */
const renderStatus = (status: string | undefined) => {
  if (status === 'draft') {
    return <StatusBadge status={status} text={_t('Admin.RECORD_STATUS_DRAFT', 'Draft')} />;
  }
  if (status === 'modified') {
    return <StatusBadge status={status} text={_t('Admin.RECORD_STATUS_MODIFIED', 'Modified')} />;
  }
  if (status === 'not_localised') {
    return <StatusBadge text={_t('Admin.RECORD_STATUS_NOT_LOCALISED', 'Not localised')} />;
  }
  return null;
};

/** The right side of the Pages section for the list view: the pages below one parent as a table */
const PageList = ({ parentId, sectionPath, sectionTitle }: PageListProps) => {
  const pages = useApiRoot().modules.cms?.resources.pages;
  const [searchParams] = useSearchParams();
  const batchActions = usePageBatchActions();
  const isSearching = (searchParams.get('q') ?? '') !== '';
  const { data: parent, error } = usePage(parentId > 0 ? parentId : null);
  const heading = parentId === 0 ? sectionTitle : (parent?.meta.title ?? null);
  useDocumentTitle(
    parentId === 0 || heading === null
      ? sectionTitle
      : inject(_t('Admin.RECORD_TITLE', '{heading} - {resource}'), {
          heading,
          resource: sectionTitle,
        }),
  );

  if (!pages) {
    return <p>{_t('Admin.SHELL_NOT_FOUND', 'This page could not be found.')}</p>;
  }
  if (heading === null) {
    return error ? (
      <>
        <h1>{sectionTitle}</h1>
        <p role="alert">{error.message}</p>
      </>
    ) : (
      <p>{_t('Admin.LOADING', 'Loading...')}</p>
    );
  }

  const route = sectionRoute(sectionPath);
  const columns = [
    { name: 'Children', title: _t('CMS.LIST_CHILDREN', 'Children'), sortable: false },
    { name: 'Title', title: _t('CMS.LIST_TITLE', 'Title'), sortable: true },
    { name: 'typeTitle', title: _t('CMS.LIST_RECORD_TYPE', 'Record type'), sortable: false },
    { name: 'LastEdited', title: _t('CMS.LIST_LAST_UPDATED', 'Last updated'), sortable: true },
  ];

  const renderCell: CellRenderer = (item, column) => {
    const title = item.meta.title ?? '';
    if (column.name === 'Children') {
      return item.meta.hasChildren === true ? (
        <Link
          className="page-list__children"
          to={`${route}/list/${item.ID}`}
          aria-label={inject(_t('CMS.SHOW_CHILDREN', 'Show children of {title}'), { title })}
        />
      ) : null;
    }
    if (column.name === 'Title') {
      return (
        <>
          <Link to={`${route}/edit/${item.ID}`}>{title}</Link>
          {renderStatus(item.meta.status)}
        </>
      );
    }
    if (column.name === 'typeTitle') {
      return item.meta.typeTitle;
    }
    return typeof item.LastEdited === 'string' ? formatDateTime(item.LastEdited) : '';
  };

  return (
    <div className="page-list">
      {parentId > 0 && (
        <Link
          className="page-list__up"
          to={`${route}/list/${parent?.meta.ancestors?.at(-1)?.ID ?? 0}`}
        >
          {_t('SilverStripe\\Forms\\GridField\\GridFieldLevelup.NavigateUp', 'Navigate up a level')}
        </Link>
      )}
      <h1>{heading}</h1>
      <ListGrid
        title={heading}
        listUrl={`${getApiUrl()}/cms/pages`}
        columns={columns}
        editPath={`${route}/edit`}
        addPath={`${route}/add/${parentId}`}
        resource="cms/pages"
        list={pages}
        // A search covers all pages
        filter={isSearching ? undefined : { ParentID: String(parentId) }}
        renderCell={renderCell}
        bulkActions={batchActions}
        hasUnsupportedMarkers={false}
      />
    </div>
  );
};

export default PageList;
