import { _t } from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { formatDateTime } from '../../lib/formatDateTime';

/** When the page was saved and published */
const PageInformation = ({
  versioned,
}: {
  versioned: NonNullable<ApiRecord['meta']['versioned']>;
}) => (
  <div className="page-information">
    <dl className="page-information__dates">
      <dt>{_t('SilverStripe\\CMS\\Model\\SiteTree.LASTSAVED', 'Last saved')}</dt>
      <dd>{formatDateTime(versioned.lastEdited)}</dd>
      {versioned.lastPublished !== null && (
        <>
          <dt>{_t('SilverStripe\\CMS\\Model\\SiteTree.LASTPUBLISHED', 'Last published')}</dt>
          <dd>{formatDateTime(versioned.lastPublished)}</dd>
        </>
      )}
    </dl>
    {versioned.lastPublished === null && (
      <p>{_t('SilverStripe\\CMS\\Model\\SiteTree.NOTPUBLISHED', 'Not published')}</p>
    )}
  </div>
);

export default PageInformation;
