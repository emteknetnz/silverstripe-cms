import { _t } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { formatDateTime } from '../../lib/formatDateTime';

/** When the page was saved and published */
const PageInformation = ({ page }: { page: NonNullable<ApiRecord['meta']['page']> }) => (
  <div className="page-information">
    <dl className="page-information__dates">
      <dt>{_t('SilverStripe\\CMS\\Model\\SiteTree.LASTSAVED', 'Last saved')}</dt>
      <dd>{formatDateTime(page.lastEdited)}</dd>
      {page.lastPublished !== null && (
        <>
          <dt>{_t('SilverStripe\\CMS\\Model\\SiteTree.LASTPUBLISHED', 'Last published')}</dt>
          <dd>{formatDateTime(page.lastPublished)}</dd>
        </>
      )}
    </dl>
    {page.lastPublished === null && (
      <p>{_t('SilverStripe\\CMS\\Model\\SiteTree.NOTPUBLISHED', 'Not published')}</p>
    )}
  </div>
);

export default PageInformation;
