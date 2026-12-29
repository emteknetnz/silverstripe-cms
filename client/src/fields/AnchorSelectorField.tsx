/* eslint-disable jsx-a11y/control-has-associated-label -- the field holder labels this control through its id */
import {
  _t,
  callApi,
  getApiUrl,
  useFieldValue,
  useQuery,
  type FieldProps,
} from '@silverstripe/admin';

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** The anchors of `data.unsaved` when they are of this page, else none */
const readUnsaved = (unsaved: unknown, pageId: number): string[] =>
  isObject(unsaved) && unsaved.pageId === pageId && Array.isArray(unsaved.anchors)
    ? unsaved.anchors.filter((anchor) => typeof anchor === 'string')
    : [];

const AnchorSelectorField = ({
  id,
  name,
  data,
  value,
  onChange,
  onBlur,
  message,
  readOnly,
  disabled,
  describedBy,
}: FieldProps) => {
  const pageId = Number(useFieldValue('PageID')) || 0;
  const canChoose = !readOnly && !disabled && pageId > 0;
  const { data: answer } = useQuery({
    queryKey: ['cms', 'pages', pageId, 'anchors'],
    queryFn: ({ signal }) =>
      callApi<{ items: string[] }>('GET', `${getApiUrl()}/cms/pages/${pageId}/anchors`, { signal }),
    enabled: canChoose,
    retry: false,
  });
  const offered = canChoose
    ? new Set([...(answer?.items ?? []), ...readUnsaved(data.unsaved, pageId)])
    : [];
  const listId = `${id}-anchors`;

  return (
    <>
      <input
        id={id}
        name={name}
        type="text"
        className="form-control"
        list={listId}
        placeholder={_t('CMS.ANCHOR_SELECT_OR_TYPE', 'Select or enter anchor')}
        value={typeof value === 'string' ? value : ''}
        readOnly={readOnly}
        disabled={disabled}
        aria-invalid={message !== null}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => onBlur()}
      />
      <datalist id={listId}>
        {Array.from(offered, (anchor) => (
          <option key={anchor} value={anchor} />
        ))}
      </datalist>
    </>
  );
};

export default AnchorSelectorField;
