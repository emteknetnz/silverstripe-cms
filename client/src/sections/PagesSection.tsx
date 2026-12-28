import { _t } from '@silverstripe/admin';
import PageTree from '../components/PageTree/PageTree';
import './PagesSection.css';

/** The props the shell passes to a section file (specs/admin-shell.md, "The menu") */
type PagesSectionProps = {
  section: { title: string };
  resources: unknown[];
  sectionPath: string;
  view: string | null;
  id: string | null;
};

// `add/<id>` is left out, because its ID names the parent and not the open page
const PAGE_VIEWS = ['edit', 'settings', 'history'];

const getActiveId = (view: string | null, id: string | null): number | null =>
  view !== null && PAGE_VIEWS.includes(view) && id !== null && /^\d+$/.test(id) && Number(id) > 0
    ? Number(id)
    : null;

const PagesSection = ({ section, sectionPath, view, id }: PagesSectionProps) => (
  <>
    <h1>{section.title}</h1>
    <div className="pages-section">
      <PageTree sectionPath={sectionPath} activeId={getActiveId(view, id)} />
      <p>{_t('Admin.SHELL_SECTION_NOT_YET', 'This section is not available yet.')}</p>
    </div>
  </>
);

export default PagesSection;
