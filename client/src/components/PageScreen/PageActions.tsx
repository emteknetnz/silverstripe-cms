import {
  applyExtensions,
  isRecordScreenActions,
  RecordActionButtons,
  RecordDates,
  useFormState,
} from '@silverstripe/admin';
import type { RecordActionsProps } from '@silverstripe/admin';
import { useFollowMove } from './useFollowMove';
import { usePageActions } from './usePageActions';

/** The actions of a page in the save bar of its content form and its settings form */
const PageActions = ({ record, extensions, tools }: RecordActionsProps) => {
  const core = usePageActions(record, tools);
  const actions = applyExtensions(
    extensions,
    'updatePageActions',
    core,
    [record],
    isRecordScreenActions,
  );
  const { isSubmitting } = useFormState();
  const isBusy =
    isSubmitting || ['follow-record', ...actions.map(({ name }) => name)].some(tools.isBusy);
  useFollowMove(record, tools, isBusy);

  return (
    <RecordActionButtons
      actions={actions}
      tools={tools}
      information={record.meta.versioned && <RecordDates versioned={record.meta.versioned} />}
    />
  );
};

export default PageActions;
