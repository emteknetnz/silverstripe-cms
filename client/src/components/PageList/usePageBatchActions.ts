import {
  _t,
  callApi,
  getApiUrl,
  inject,
  openConfirm,
  toast,
  useQueryClient,
} from '@silverstripe/admin';
import type { ListBulkAction } from '@silverstripe/admin';

type Row = Parameters<ListBulkAction['onClick']>[0][number];

/** The parts of a batch answer that the notice reads */
type BatchAnswer = {
  items: unknown[];
  removed: number[];
  errors: { id?: number; value: string }[];
};

type BatchAction = {
  name: 'publish' | 'unpublish' | 'archive';
  label: string;
  canApply: (row: Row) => boolean;
  prompt: string;
  result: string;
  isDangerous?: boolean;
};

const toNotice = ({ result }: BatchAction, answer: BatchAnswer, rows: readonly Row[]) => {
  const count = answer.items.length + answer.removed.length;
  const failures = answer.errors.map(({ id, value }) =>
    inject(_t('RelationGrid.BULK_FAILED_ROW', '{label}: {message}'), {
      label: rows.find((row) => row.ID === id)?.meta.title ?? '',
      message: value,
    }),
  );
  return [inject(result, { num: String(count) }), ...failures].join(' ');
};

/** The batch actions of the list view, which each send one request for the checked pages they can change */
export const usePageBatchActions = (): ListBulkAction[] => {
  const queryClient = useQueryClient();

  const actions: BatchAction[] = [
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
  ];

  /** Resolves to false when nothing was changed, so the grid keeps the rows checked */
  const runBatch = async (action: BatchAction, checked: readonly Row[]) => {
    const { name, label, isDangerous } = action;
    const rows = checked.filter(action.canApply);
    if (rows.length === 0) {
      toast(_t('CMS.BATCH_NONE_APPLY', 'This action applies to none of the selected pages.'));
      return false;
    }
    const leftOut = checked.length - rows.length;
    const prompt = inject(action.prompt, { num: String(checked.length) });
    const note = inject(
      _t('CMS.BATCH_LEFT_OUT', '{count} of them do not allow this action and are left out.'),
      { count: String(leftOut) },
    );
    const message = leftOut > 0 ? `${prompt}\n\n${note}` : prompt;
    if (!(await openConfirm({ title: label, message, confirmLabel: label, isDangerous }))) {
      return false;
    }
    try {
      const answer = await callApi<BatchAnswer>('POST', `${getApiUrl()}/cms/pages:${name}`, {
        body: { ids: rows.map(({ ID }) => ID) },
      });
      if (answer !== null) {
        toast(toNotice(action, answer, rows));
      }
    } catch (failure) {
      toast(failure instanceof Error ? failure.message : String(failure));
      return false;
    }
    // The grid reads its list again itself, but knows nothing of the tree
    void queryClient.invalidateQueries({ queryKey: ['pagetree'] });
  };

  return actions.map((action) => ({
    name: action.name,
    label: action.label,
    onClick: (rows) => runBatch(action, rows),
  }));
};
