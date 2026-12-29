import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  _t,
  ApiError,
  callApi,
  getApiUrl,
  openConfirm,
  useFieldValue,
  useFormState,
  type FieldProps,
} from '@silverstripe/admin';
import './SiteTreeURLSegmentField.css';

type Segment = {
  prefix: string;
  suffix: string;
  defaultUrl: string;
  isPublished: boolean;
  isHomePage: boolean;
};

const TITLE_PAUSE_MS = 500;
const LINK_MAX_LENGTH = 55;
const LINK_SIDE_LENGTH = 26;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const readText = (value: unknown): string => (typeof value === 'string' ? value : '');

const readSegment = (value: unknown): Segment => {
  const segment = isObject(value) ? value : {};
  return {
    prefix: readText(segment.prefix),
    suffix: readText(segment.suffix),
    defaultUrl: readText(segment.defaultUrl),
    isPublished: segment.isPublished === true,
    isHomePage: segment.isHomePage === true,
  };
};

const decodeSegment = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const cutMiddle = (text: string): string =>
  text.length > LINK_MAX_LENGTH
    ? `${text.slice(0, LINK_SIDE_LENGTH)}...${text.slice(-LINK_SIDE_LENGTH)}`
    : text;

const readMessage = (error: unknown): string =>
  error instanceof ApiError
    ? error.message
    : _t('CMS.URLSegmentFailed', 'The URL segment could not be suggested. Try again.');

const SiteTreeURLSegmentField = ({
  id,
  data,
  value,
  onChange,
  onBlur,
  readOnly,
  message,
  describedBy,
}: FieldProps) => {
  const { helper } = data;
  const segment = readSegment(data.segment);
  const stored = readText(value);
  const shown = decodeSegment(stored);
  const title = readText(useFieldValue('Title'));
  const { dirtyNames } = useFormState();
  const isTitleDirty = dirtyNames.includes('Title');
  const isSegmentDirty = dirtyNames.includes('URLSegment');
  const canEdit = !readOnly && helper !== undefined;

  const [draft, setDraft] = useState<string | null>(null);
  const [isOffered, setIsOffered] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const isEscapePressed = useRef(false);
  // A request's answer is used only while the number it was sent with is the latest one
  const titleTicket = useRef(0);
  const editTicket = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const seen = useRef({ title, stored, isTitleDirty });
  const latest = useRef({ title, shown });
  const isEditing = draft !== null;

  useEffect(() => {
    latest.current = { title, shown };
  }, [title, shown]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
    } else if (wasEditing.current) {
      editRef.current?.focus();
    }
    wasEditing.current = isEditing;
  }, [isEditing]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const take = async (text: string, isCurrent: () => boolean): Promise<boolean> => {
    if (helper === undefined) {
      return false;
    }
    setError(null);
    try {
      const answer = await callApi<{ URLSegment: string }>(
        'POST',
        `${getApiUrl()}/${helper.resource}:${helper.operation}`,
        { body: { Title: text, ParentID: helper.parent, id: helper.id } },
      );
      if (answer === null || !isCurrent()) {
        return false;
      }
      onChange(decodeSegment(answer.URLSegment));
      return true;
    } catch (failure) {
      if (isCurrent()) {
        setError(readMessage(failure));
      }
      return false;
    }
  };

  const takeForTitle = async (text: string): Promise<boolean> => {
    const ticket = titleTicket.current;
    const isTaken = await take(text, () => titleTicket.current === ticket);
    if (isTaken) {
      setIsOffered(false);
    }
    return isTaken;
  };

  const dropTitleRequest = () => {
    clearTimeout(timer.current);
    titleTicket.current += 1;
  };

  useEffect(() => {
    const previous = seen.current;
    seen.current = { title, stored, isTitleDirty };
    const isNewTitle = title !== previous.title;
    // A save makes the title clean without a change. A reread leaves nothing dirty, also when the title was
    const isSaved = !isNewTitle && previous.isTitleDirty && !isTitleDirty;
    const isFromServer = isNewTitle && !isTitleDirty && (!previous.isTitleDirty || !isSegmentDirty);
    if (!isSaved && !isNewTitle) {
      return;
    }
    dropTitleRequest();
    if (isSaved || isFromServer || title === '' || !canEdit) {
      setIsOffered(false);
      return;
    }
    timer.current = setTimeout(() => {
      const isNewPage = !segment.isPublished && latest.current.shown.startsWith(segment.defaultUrl);
      if (isNewPage) {
        void takeForTitle(title);
      } else {
        setIsOffered(true);
      }
    }, TITLE_PAUSE_MS);
    // Only a change of these is a change of the title or a save
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, stored, isTitleDirty]);

  const handleUpdate = async () => {
    if (segment.isHomePage) {
      const isConfirmed = await openConfirm({
        title: _t('CMS.RemoveHomePageWarningTitle', 'Remove your home page?'),
        message: _t(
          'CMS.RemoveHomePageWarningMessage',
          'Warning: This page is the home page. By changing the URL segment visitors will not be able to view it.',
        ),
        confirmLabel: _t('CMS.RemoveHomePageWarningLabel', 'Remove'),
        isDangerous: true,
      });
      if (!isConfirmed) {
        return;
      }
    }
    // The button goes with the answer, and would take the focus with it
    if (await takeForTitle(latest.current.title)) {
      editRef.current?.focus();
    }
  };

  const open = () => {
    setError(null);
    setDraft(shown);
  };

  const close = () => {
    editTicket.current += 1;
    setDraft(null);
    onBlur();
  };

  const cancel = () => {
    setError(null);
    close();
  };

  const submit = async () => {
    if (draft === null || draft.trim() === '') {
      return;
    }
    dropTitleRequest();
    editTicket.current += 1;
    const ticket = editTicket.current;
    if (await take(draft, () => editTicket.current === ticket)) {
      setIsOffered(false);
      close();
    }
  };

  const handleInputKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void submit();
    }
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && isEditing) {
      event.preventDefault();
      event.stopPropagation();
      isEscapePressed.current = true;
      cancel();
    }
  };

  // A dialog closes on the release of Escape, which reaches the "Edit" button after the input has closed
  const handleKeyUp = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && isEscapePressed.current) {
      event.stopPropagation();
      isEscapePressed.current = false;
    }
  };

  const address = `${segment.prefix}${shown}${segment.suffix}`;

  return (
    <div className="url-segment-field" onKeyDown={handleKeyDown} onKeyUp={handleKeyUp}>
      {draft === null ? (
        <>
          <a
            className="url-segment-field__link"
            href={`${segment.prefix}${encodeURIComponent(shown)}${segment.suffix}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {cutMiddle(address)}
          </a>
          {canEdit && (
            <button
              type="button"
              ref={editRef}
              className="btn btn-outline-secondary btn-sm"
              aria-describedby={describedBy}
              onClick={open}
            >
              {_t('SilverStripe\\CMS\\Forms\\SiteTreeURLSegmentField.Edit', 'Edit')}
            </button>
          )}
          {canEdit && isOffered && (
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              onClick={() => void handleUpdate()}
            >
              {_t('CMS.UpdateURL', 'Update URL')}
            </button>
          )}
        </>
      ) : (
        <>
          {/* eslint-disable-next-line jsx-a11y/control-has-associated-label -- the form holder labels it by id */}
          <input
            ref={inputRef}
            id={id}
            type="text"
            className="form-control url-segment-field__input"
            value={draft}
            aria-invalid={error !== null || message !== null}
            aria-describedby={describedBy}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={handleInputKeyDown}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={draft.trim() === ''}
            onClick={() => void submit()}
          >
            {_t('SilverStripe\\CMS\\Forms\\SiteTreeURLSegmentField.OK', 'OK')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={cancel}>
            {_t('SilverStripe\\CMS\\Forms\\SiteTreeURLSegmentField.Cancel', 'Cancel')}
          </button>
        </>
      )}
      {error !== null && (
        <div role="alert" className="invalid-feedback d-block">
          {error}
        </div>
      )}
    </div>
  );
};

export default SiteTreeURLSegmentField;
