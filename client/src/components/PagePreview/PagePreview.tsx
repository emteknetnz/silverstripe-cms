import { _t } from '@silverstripe/admin';
import './PagePreview.css';

type PagePreviewProps = {
  pageId: number;
  previewUrl: string;
  /** Goes up each time the stored draft changes, so the frame loads it again */
  loadCount: number;
};

/** The saved draft of a page in a frame */
const PagePreview = ({ pageId, previewUrl, loadCount }: PagePreviewProps) => (
  <iframe
    // A new frame, because one that stays and goes to an address adds a history entry
    key={`${pageId} ${loadCount} ${previewUrl}`}
    className="page-preview"
    title={_t('CMS.PAGE_PREVIEW', 'Page preview')}
    src={previewUrl}
  />
);

export default PagePreview;
