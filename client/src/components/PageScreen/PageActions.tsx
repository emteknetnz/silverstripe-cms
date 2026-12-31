import { applyExtensions, useFormState } from '@silverstripe/admin';
import type { RecordActionsProps } from '@silverstripe/admin';
import MoreOptions from './MoreOptions';
import { isPageActions, type PageAction } from './pageActionList';
import PageInformation from './PageInformation';
import { useFollowMove } from './useFollowMove';
import { usePageActions } from './usePageActions';

/** The actions of a page in the save bar of its content form and its settings form */
const PageActions = ({ record, extensions, tools }: RecordActionsProps) => {
  const core = usePageActions(record, tools);
  const actions = applyExtensions(extensions, 'updatePageActions', core, [record], isPageActions);
  const { isSubmitting } = useFormState();
  const isBusy =
    isSubmitting || ['follow-move', ...actions.map(({ name }) => name)].some(tools.isBusy);
  useFollowMove(record, tools, isBusy);

  const renderButton = (action: PageAction, className: string, dismiss?: () => void) => {
    const { name, label, onClick, disabled } = action;
    const isBusy = tools.isBusy(name);
    const choose = () => {
      dismiss?.();
      const result = onClick();
      // Only an action that returns a promise is busy
      if (result instanceof Promise) {
        void tools.run(name, () => result);
      }
    };
    return (
      <button
        key={name}
        type="button"
        className={className}
        aria-disabled={disabled || isBusy ? true : undefined}
        aria-busy={isBusy ? true : undefined}
        onClick={disabled || isBusy ? undefined : choose}
      >
        {label}
      </button>
    );
  };

  return (
    <>
      {actions
        .filter(({ group }) => group !== 'more')
        .map((action) => renderButton(action, 'btn btn-primary'))}
      <MoreOptions>
        {(dismiss) => (
          <>
            {record.meta.versioned && <PageInformation versioned={record.meta.versioned} />}
            {actions
              .filter(({ group }) => group === 'more')
              .map((action) => renderButton(action, 'btn btn-secondary', dismiss))}
          </>
        )}
      </MoreOptions>
    </>
  );
};

export default PageActions;
