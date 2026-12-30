import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  _t,
  applyExtensions,
  FormEditScreen,
  getApiUrl,
  inject,
  useDocumentTitle,
  useExtensions,
  useQueryClient,
} from '@silverstripe/admin';
import { sectionRoute } from '../../lib/sectionRoute';
import { usePage } from '../../lib/usePage';
import { getModeQuery, type PreviewMode } from '../../lib/usePreviewMode';
import PagePreview from '../PagePreview/PagePreview';
import PreviewModeSelector from '../PagePreview/PreviewModeSelector';
import { PreviewReloadProvider } from '../PagePreview/previewReload';
import PageActions from './PageActions';
import { OpenedAtContext } from './useFollowMove';
import './PageScreen.css';

type PageScreenProps = {
  id: number;
  view: 'edit' | 'settings';
  sectionPath: string;
  sectionTitle: string;
  mode: PreviewMode;
  onChangeMode: (mode: PreviewMode) => void;
};

const isString = (value: unknown): value is string => typeof value === 'string';

const OpenedForm = ({ answeredAt, children }: { answeredAt: number; children: ReactNode }) => {
  const [openedAt] = useState(answeredAt);
  return <OpenedAtContext.Provider value={openedAt}>{children}</OpenedAtContext.Provider>;
};

/** The right side of the Pages section for one page: its heading and its content or settings form */
const PageScreen = ({
  id,
  view,
  sectionPath,
  sectionTitle,
  mode,
  onChangeMode,
}: PageScreenProps) => {
  const queryClient = useQueryClient();
  const [loadCount, setLoadCount] = useState(0);
  const reloadPreview = () => setLoadCount((count) => count + 1);
  const { data: page, error, dataUpdatedAt, isFetching } = usePage(id);
  const extensions = useExtensions(page?.meta.extensions ?? []);
  const heading =
    page && extensions
      ? applyExtensions(extensions, 'updateTitle', page.meta.title ?? '', [page], isString)
      : null;
  useDocumentTitle(
    heading === null
      ? sectionTitle
      : inject(_t('Admin.RECORD_TITLE', '{heading} - {resource}'), {
          heading,
          resource: sectionTitle,
        }),
  );

  // Data first, because a later read that fails must not replace the form
  if (!page) {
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
  const query = getModeQuery(mode);
  const forms = [
    { name: 'edit', label: _t('SilverStripe\\CMS\\Controllers\\CMSMain.TabContent', 'Content') },
    {
      name: 'settings',
      label: _t('SilverStripe\\CMS\\Controllers\\CMSMain.TabSettings', 'Settings'),
    },
    { name: 'history', label: _t('SilverStripe\\CMS\\Controllers\\CMSMain.TabHistory', 'History') },
  ];

  return (
    <div className="page-screen">
      <nav aria-label={_t('CMS.BREADCRUMB', 'Breadcrumb')}>
        <ol className="page-screen__breadcrumb">
          <li>
            <Link to={route}>{sectionTitle}</Link>
          </li>
          {page.meta.ancestors?.map((ancestor) => (
            <li key={ancestor.ID}>
              <Link to={`${route}/edit/${ancestor.ID}${query}`}>{ancestor.Title}</Link>
            </li>
          ))}
        </ol>
      </nav>
      {heading === null ? null : <h1>{heading}</h1>}
      <p>{page.meta.typeTitle}</p>
      <nav aria-label={_t('CMS.PAGE_FORMS', 'Page forms')}>
        <ul className="page-screen__forms">
          {forms.map(({ name, label }) => (
            <li key={name}>
              <Link
                to={`${route}/${name}/${id}${query}`}
                aria-current={name === view ? 'page' : undefined}
                // The router does not see a change of the mode, so this would count as leaving the form
                onClick={name === view ? (event) => event.preventDefault() : undefined}
              >
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <PreviewModeSelector mode={mode} onChange={onChangeMode} />
      <div className={`page-screen__panes${mode === 'split' ? ' page-screen__panes--split' : ''}`}>
        {/* Hidden and not removed, so the form keeps what the user typed */}
        <div className="page-screen__form" hidden={mode === 'preview'}>
          <PreviewReloadProvider value={reloadPreview}>
            {/* Another page or the other form starts a form of its own */}
            <OpenedForm key={`${id}-${view}`} answeredAt={dataUpdatedAt}>
              <FormEditScreen
                recordUrl={`${getApiUrl()}/cms/pages/${id}`}
                variant={view === 'settings' ? 'settings' : undefined}
                omitFieldName={view === 'settings' ? 'ParentType' : null}
                // The settings form reads another variant, and an answer that is being read again is old
                initialRecord={
                  view === 'edit' && !isFetching
                    ? { record: page, readAt: dataUpdatedAt }
                    : undefined
                }
                canDelete={false}
                recordActions={PageActions}
                savedLabel={_t('SilverStripe\\CMS\\Model\\SiteTree.BUTTONSAVED', 'Saved')}
                // After the read, so the frame does not load the old address again
                onWritten={() =>
                  void queryClient.invalidateQueries({ queryKey: ['pagetree'] }).then(reloadPreview)
                }
              />
            </OpenedForm>
          </PreviewReloadProvider>
        </div>
        {mode !== 'edit' && page.meta.page ? (
          <PagePreview pageId={id} previewUrl={page.meta.page.previewUrl} loadCount={loadCount} />
        ) : null}
      </div>
    </div>
  );
};

export default PageScreen;
