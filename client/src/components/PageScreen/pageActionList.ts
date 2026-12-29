export type PageAction = {
  name: string;
  label: string;
  onClick: () => void | Promise<void>;
  disabled?: boolean;
  /** `major` when not given */
  group?: 'major' | 'more';
};

/** The validator of `updatePageActions` */
export const isPageActions = (value: unknown): value is PageAction[] =>
  Array.isArray(value) &&
  value.every(
    (action: unknown) =>
      typeof action === 'object' &&
      action !== null &&
      'name' in action &&
      typeof action.name === 'string' &&
      'label' in action &&
      typeof action.label === 'string' &&
      'onClick' in action &&
      typeof action.onClick === 'function',
  );
