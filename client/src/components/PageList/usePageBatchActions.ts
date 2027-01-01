import { _t, getApiUrl, useBatchActions, useQueryClient } from '@silverstripe/admin';
import type { ListBulkAction } from '@silverstripe/admin';

/** The batch actions of the list view, with their texts and the rules for the pages they can change */
export const usePageBatchActions = (): ListBulkAction[] => {
  const queryClient = useQueryClient();
  return useBatchActions({
    listUrl: `${getApiUrl()}/cms/pages`,
    actions: [
      {
        name: 'publish',
        label: _t('SilverStripe\\CMS\\Model\\SiteTree.BUTTONSAVEPUBLISH', 'Publish'),
        canApply: (row) => row.meta.can?.publish === true,
        prompt: _t(
          'Admin.BATCH_PUBLISH_PROMPT',
          'You have {num} page(s) selected.\n\nDo you really want to publish?',
        ),
        result: _t('CMS.BATCH_PUBLISHED', 'Published {num} page(s).'),
      },
      {
        name: 'unpublish',
        label: _t('SilverStripe\\CMS\\Model\\SiteTree.BUTTONUNPUBLISH', 'Unpublish'),
        canApply: (row) => row.meta.can?.unpublish === true && row.meta.status !== 'draft',
        prompt: _t(
          'Admin.BATCH_UNPUBLISH_PROMPT',
          'You have {num} page(s) selected.\n\nDo you really want to unpublish',
        ),
        result: _t('CMS.BATCH_UNPUBLISHED', 'Unpublished {num} page(s).'),
      },
      {
        name: 'archive',
        label: _t(
          'SilverStripe\\CMS\\Controllers\\CMSMain.UNPUBLISH_AND_ARCHIVE',
          'Unpublish and archive',
        ),
        canApply: (row) => row.meta.can?.archive === true,
        prompt: _t(
          'Admin.BATCH_ARCHIVE_PROMPT',
          'You have {num} page(s) selected.\n\nAre you sure you want to archive these pages?\n\nThese pages and all of their children pages will be unpublished and sent to the archive.',
        ),
        result: _t('CMS.BATCH_ARCHIVED', 'Archived {num} page(s).'),
        isDangerous: true,
      },
    ],
    texts: {
      noneApply: _t('CMS.BATCH_NONE_APPLY', 'This action applies to none of the selected pages.'),
      leftOut: _t(
        'CMS.BATCH_LEFT_OUT',
        '{count} of them do not allow this action and are left out.',
      ),
    },
    // The grid reads its list again itself, but knows nothing of the tree
    onChanged: () => void queryClient.invalidateQueries({ queryKey: ['pagetree'] }),
  });
};
