import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { _t, useApiRoot } from '@silverstripe/admin';
import { sectionRoute } from '../../lib/sectionRoute';
import { usePage } from '../../lib/usePage';
import './PageToolbar.css';

type PageToolbarProps = {
  sectionPath: string;
  activeId: number | null;
  hasSearch: boolean;
};

/** The search for pages, which opens the list view with the text */
const PageSearch = ({ listRoute }: { listRoute: string }) => {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const label = _t('CMS.SEARCH_PAGES', 'Search pages');

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    const query = text.trim() === '' ? '' : `?${new URLSearchParams({ q: text }).toString()}`;
    void navigate(`${listRoute}${query}`);
  };

  return (
    <form className="page-toolbar__search" onSubmit={submitSearch}>
      <input
        type="search"
        className="form-control"
        aria-label={label}
        placeholder={label}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <button type="submit" className="btn btn-secondary">
        {_t('Admin.SEARCH', 'Search')}
      </button>
    </form>
  );
};

/** The links, the actions and the search above the page tree */
const PageToolbar = ({ sectionPath, activeId, hasSearch }: PageToolbarProps) => {
  const canCreateAtRoot = useApiRoot().modules.cms?.resources.pages?.can.create === true;
  const { data: page } = usePage(activeId);
  const route = sectionRoute(sectionPath);
  const rootId = canCreateAtRoot ? 0 : null;
  const parentId = page?.meta.can.addChildren === true ? page.ID : rootId;
  const listId = page?.meta.ancestors?.at(-1)?.ID ?? 0;

  return (
    <div className="page-toolbar">
      {parentId !== null && (
        <Link className="btn btn-primary" to={`${route}/add/${parentId}`}>
          {_t('SilverStripe\\CMS\\Controllers\\CMSMain.AddNewButton', 'Add new')}
        </Link>
      )}
      <div className="page-toolbar__views">
        <Link to={route}>
          {_t('SilverStripe\\CMS\\Controllers\\CMSMain.TreeView', 'Tree View')}
        </Link>
        <Link to={`${route}/list/${listId}`}>
          {_t('SilverStripe\\CMS\\Controllers\\CMSMain.ListView', 'List View')}
        </Link>
      </div>
      {hasSearch && <PageSearch listRoute={`${route}/list/0`} />}
    </div>
  );
};

export default PageToolbar;
