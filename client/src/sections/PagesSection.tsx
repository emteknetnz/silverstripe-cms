import { _t, useDocumentTitle } from '@silverstripe/admin';
import AddPage from '../components/AddPage/AddPage';
import PageList from '../components/PageList/PageList';
import PageScreen from '../components/PageScreen/PageScreen';
import PageToolbar from '../components/PageToolbar/PageToolbar';
import PageTree from '../components/PageTree/PageTree';
import { getModeQuery, usePreviewMode } from '../lib/usePreviewMode';
import './PagesSection.css';

/** The props the shell passes to a section file (specs/admin-shell.md, "The menu") */
type PagesSectionProps = {
  section: { title: string };
  resources: unknown[];
  sectionPath: string;
  view: string | null;
  id: string | null;
};

// `add/<id>` and `list/<id>` are left out, because their ID names a parent and not the open page
const PAGE_VIEWS = ['edit', 'settings', 'history'];

const getActiveId = (view: string | null, id: string | null): number | null =>
  view !== null && PAGE_VIEWS.includes(view) && id !== null && /^\d+$/.test(id) && Number(id) > 0
    ? Number(id)
    : null;

/** The parent that an add or list address names, 0 for the top level */
const getParentId = (id: string | null): number | null =>
  id !== null && /^\d+$/.test(id) ? Number(id) : null;

const getMessage = (view: string | null, activeId: number | null): string => {
  if (view === null) {
    return _t('CMS.CHOOSE_PAGE', 'Choose a page in the tree to edit it.');
  }
  if (view === 'history' && activeId !== null) {
    return _t('Admin.SHELL_SECTION_NOT_YET', 'This section is not available yet.');
  }
  return _t('Admin.SHELL_NOT_FOUND', 'This page could not be found.');
};

/** The right side of a view with no page screen, under the section's title */
const SectionMessage = ({ title, message }: { title: string; message: string }) => {
  useDocumentTitle(title);
  return (
    <>
      <h1>{title}</h1>
      <p>{message}</p>
    </>
  );
};

const PagesSection = ({ section, sectionPath, view, id }: PagesSectionProps) => {
  const activeId = getActiveId(view, id);

  const parentId = getParentId(id);

  const [mode, setMode] = usePreviewMode(
    activeId !== null && (view === 'edit' || view === 'settings'),
  );
  const modeQuery = getModeQuery(mode);

  const renderMain = () => {
    if (activeId !== null && (view === 'edit' || view === 'settings')) {
      return (
        <PageScreen
          id={activeId}
          view={view}
          sectionPath={sectionPath}
          sectionTitle={section.title}
          mode={mode}
          onChangeMode={setMode}
        />
      );
    }
    if (view === 'list' && parentId !== null) {
      return (
        // Another parent starts with nothing selected
        <PageList
          key={parentId}
          parentId={parentId}
          sectionPath={sectionPath}
          sectionTitle={section.title}
        />
      );
    }
    if (view === 'add' && parentId !== null) {
      // No key, because the name and the type stay through a change of the parent
      return <AddPage parentId={parentId} sectionPath={sectionPath} sectionTitle={section.title} />;
    }
    return <SectionMessage title={section.title} message={getMessage(view, activeId)} />;
  };

  return (
    <div className="pages-section">
      <div>
        <PageToolbar
          sectionPath={sectionPath}
          activeId={activeId}
          // The grid of a list has a search box of its own
          hasSearch={!(view === 'list' && parentId !== null)}
        />
        <PageTree sectionPath={sectionPath} activeId={activeId} linkQuery={modeQuery} />
      </div>
      <div className="pages-section__main">{renderMain()}</div>
    </div>
  );
};

export default PagesSection;
