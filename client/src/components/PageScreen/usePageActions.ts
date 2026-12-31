import { useLocation, useNavigate } from 'react-router-dom';
import { _t, toast, useFormState } from '@silverstripe/admin';
import type { ApiRecord, RecordActionTools } from '@silverstripe/admin';
import type { PageAction } from './pageActionList';
import { usePageOperations } from './usePageOperations';

/** The core actions of the page screen, for the record and the state of the open form */
export const usePageActions = (record: ApiRecord, tools: RecordActionTools): PageAction[] => {
  const { isDirty } = useFormState();
  const { isConfirmed, runOperation, notify } = usePageOperations(record);
  const navigate = useNavigate();
  // The first segment of the router path is the section
  const route = `/${useLocation().pathname.split('/')[1]}`;
  const { can, status, ownedChanges, hasChildren, versioned } = record.meta;
  const liveVersion = versioned?.liveVersion ?? null;

  const duplicate = (name: string, label: string, withChildren: boolean): PageAction => ({
    name,
    label,
    group: 'more',
    onClick: async () => {
      if (!(await isConfirmed(name, label))) {
        return;
      }
      const copy = await runOperation('duplicate', withChildren ? { withChildren } : {});
      if (copy === null) {
        return;
      }
      notify(
        withChildren
          ? _t(
              'SilverStripe\\Admin\\LeftAndMain.DUPLICATED_RECORD_WITH_CHILDREN',
              'Duplicated {name} "{title}" and children',
            )
          : _t('SilverStripe\\Admin\\LeftAndMain.DUPLICATED_RECORD', 'Duplicated {name} "{title}"'),
        copy,
      );
      navigate(`${route}/edit/${copy.ID}`);
    },
  });

  const actions: PageAction[] = [];
  if (can.publish) {
    const isPublished = status === 'published' && ownedChanges !== true && !isDirty;
    const label = isPublished
      ? _t('SilverStripe\\CMS\\Model\\SiteTree.BUTTONPUBLISHED', 'Published')
      : _t('SilverStripe\\CMS\\Model\\SiteTree.BUTTONSAVEPUBLISH', 'Publish');
    actions.push({
      name: 'publish',
      label,
      disabled: isPublished,
      group: 'major',
      onClick: async () => {
        if (!(await isConfirmed('publish', label)) || !(await tools.save())) {
          return;
        }
        const published = await runOperation('publish');
        if (published !== null) {
          notify(
            _t('SilverStripe\\Admin\\LeftAndMain.PUBLISHED_RECORD', 'Published {name} "{title}"'),
            published,
          );
        }
        await tools.refreshRecord();
      },
    });
  }
  if (can.unpublish && status !== 'draft') {
    const label = _t('SilverStripe\\CMS\\Model\\SiteTree.BUTTONUNPUBLISH', 'Unpublish');
    actions.push({
      name: 'unpublish',
      label,
      group: 'more',
      onClick: async () => {
        if (!(await isConfirmed('unpublish', label))) {
          return;
        }
        const unpublished = await runOperation('unpublish');
        if (unpublished !== null) {
          notify(
            _t(
              'SilverStripe\\Admin\\LeftAndMain.UNPUBLISHED_RECORD',
              'Unpublished {name} "{title}"',
            ),
            unpublished,
          );
        }
        await tools.refreshRecord();
      },
    });
  }
  if (can.rollback && liveVersion !== null && status === 'modified') {
    const label = _t(
      'SilverStripe\\CMS\\Model\\SiteTree.BUTTONCANCELDRAFT',
      'Cancel draft changes',
    );
    actions.push({
      name: 'rollback',
      label,
      group: 'more',
      onClick: async () => {
        const message = _t(
          'CMS.ConfirmRestoreFromLive',
          'Are you sure you want to revert draft to when the page was last published?',
        );
        if (!(await isConfirmed('rollback', label, { message }))) {
          return;
        }
        await runOperation('rollback', { version: liveVersion });
        toast(
          _t(
            'SilverStripe\\Admin\\LeftAndMain.ROLLEDBACK_PUBLISHED',
            'Rolled back to published version.',
          ),
        );
        await tools.reload();
      },
    });
  }
  if (can.duplicate && can.edit) {
    actions.push(duplicate('duplicate', _t('CMS.Duplicate', 'Duplicate'), false));
    if (hasChildren) {
      const label = _t('CMS.DuplicateWithChildren', 'Duplicate with children');
      actions.push(duplicate('duplicate-with-children', label, true));
    }
  }
  if (can.archive) {
    const label =
      status === 'draft'
        ? _t('SilverStripe\\CMS\\Controllers\\CMSMain.ARCHIVE', 'Archive')
        : _t(
            'SilverStripe\\CMS\\Controllers\\CMSMain.UNPUBLISH_AND_ARCHIVE',
            'Unpublish and archive',
          );
    actions.push({
      name: 'archive',
      label,
      group: 'more',
      onClick: async () => {
        if (!(await isConfirmed('archive', label, { isDangerous: true }))) {
          return;
        }
        // The answer holds only the ID, so the notice names the record that the form read
        await runOperation<{ id: number }>('archive');
        notify(
          _t('SilverStripe\\Admin\\LeftAndMain.ARCHIVED_RECORD', 'Archived {name} "{title}"'),
          record,
        );
        tools.discardChanges();
        navigate(route);
      },
    });
  }
  return actions;
};
