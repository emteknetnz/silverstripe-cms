import { useId, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  _t,
  ApiError,
  ApiTreePicker,
  callApi,
  getApiUrl,
  inject,
  useDocumentTitle,
  useMutation,
  useQuery,
  useQueryClient,
} from '@silverstripe/admin';
import type { ApiRecord } from '@silverstripe/admin';
import { sectionRoute } from '../../lib/sectionRoute';
import { usePage } from '../../lib/usePage';
import ChoiceRadio from './ChoiceRadio';
import './AddPage.css';

type AddPageProps = {
  /** The parent that the URL names, 0 for the top level */
  parentId: number;
  sectionPath: string;
  sectionTitle: string;
};

type PageType = { className: string; title: string; description?: string };

const AddPage = ({ parentId, sectionPath, sectionTitle }: AddPageProps) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const id = useId();
  const route = sectionRoute(sectionPath);
  const listUrl = `${getApiUrl()}/cms/pages`;
  const heading = _t('SilverStripe\\CMS\\Controllers\\CMSPageAddController.Title', 'Add page');
  useDocumentTitle(
    inject(_t('Admin.RECORD_TITLE', '{heading} - {resource}'), {
      heading,
      resource: sectionTitle,
    }),
  );

  // "Under another page" before a page is chosen, which no URL names
  const [isChoosingParent, setChoosingParent] = useState(false);
  const [shownParentId, setShownParentId] = useState(parentId);
  if (shownParentId !== parentId) {
    setShownParentId(parentId);
    setChoosingParent(false);
  }
  const isUnder = parentId > 0 || isChoosingParent;
  // Null while the place is not known
  const location = isUnder && parentId === 0 ? null : parentId;
  const parent = usePage(parentId > 0 ? parentId : null);
  const [chosenType, setChosenType] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [shownLocation, setShownLocation] = useState(location);
  if (shownLocation !== location) {
    setShownLocation(location);
    setErrors([]);
  }

  const createUrl = location === 0 ? listUrl : `${listUrl}/${location}/children`;
  const types = useQuery({
    queryKey: ['pagetypes', location],
    queryFn: () =>
      callApi<{ items: PageType[] }>(
        'GET',
        location === 0 ? `${listUrl}/types` : `${listUrl}/${location}/types`,
      ),
    enabled: location !== null,
    retry: false,
    // A place that is chosen again is read again, with no types of the earlier read on the screen
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const items = (location === null ? undefined : types.data?.items) ?? [];
  const type = items.some((item) => item.className === chosenType)
    ? chosenType
    : (items[0]?.className ?? null);

  // A ref, because two clicks can both come before the render that disables the button
  const isCreating = useRef(false);
  const create = useMutation({
    mutationFn: (body: Record<string, string>) => callApi<ApiRecord>('POST', createUrl, { body }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pagetree'] });
      void queryClient.invalidateQueries({ queryKey: ['list', listUrl] });
      // The parent picker keeps branches of its own, which are never read again otherwise
      void queryClient.invalidateQueries({ queryKey: ['treepicker', listUrl] });
    },
    onSettled: () => {
      isCreating.current = false;
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (type === null || isCreating.current) {
      return;
    }
    isCreating.current = true;
    setErrors([]);
    create.mutate(
      { ClassName: type, ...(name.trim() === '' ? {} : { Title: name }) },
      {
        onSuccess: (page) => {
          if (page !== null) {
            navigate(`${route}/edit/${page.ID}`);
          }
        },
        onError: (error) =>
          setErrors(
            error instanceof ApiError
              ? error.errors.map((item) => item.value ?? '')
              : [error.message],
          ),
      },
    );
  };

  const chooseParent = (nextId: number) => {
    // Not for a page: the URL changes later, and the place would be the top level until it does
    if (nextId === 0) {
      setChoosingParent(false);
    }
    if (nextId !== parentId) {
      navigate(`${route}/add/${nextId}`, { replace: true });
    }
  };

  const parentLabel = _t('SilverStripe\\CMS\\Model\\SiteTree.PARENTID', 'Parent page');
  const parentTitle = parent.data?.meta.title;

  return (
    <form className="add-page" onSubmit={handleSubmit}>
      <h1>{heading}</h1>
      <fieldset>
        <legend>
          {_t(
            'SilverStripe\\CMS\\Controllers\\CMSMain.ChoosePageParentMode',
            'Choose where to create this page',
          )}
        </legend>
        <ChoiceRadio
          id={`${id}-top`}
          name={`${id}-place`}
          label={_t(
            'SilverStripe\\CMS\\Controllers\\CMSPageAddController.ParentMode_top',
            'Top level',
          )}
          isChecked={!isUnder}
          onChoose={() => chooseParent(0)}
        />
        <ChoiceRadio
          id={`${id}-under`}
          name={`${id}-place`}
          label={_t(
            'SilverStripe\\CMS\\Controllers\\CMSPageAddController.ParentMode_child',
            'Under another page',
          )}
          isChecked={isUnder}
          onChoose={() => setChoosingParent(true)}
        />
        {isUnder && (
          <ApiTreePicker
            id={`${id}-parent`}
            name="ParentID"
            title={parentLabel}
            type="custom"
            schemaType="Custom"
            component={null}
            fieldClass="ApiTreePicker"
            holderId={`${id}-parent-holder`}
            description={null}
            rightTitle={null}
            leftTitle={null}
            extraClass=""
            readOnly={false}
            disabled={false}
            autoFocus={false}
            attributes={{}}
            data={{
              picker: {
                kind: 'tree',
                multiple: false,
                list: listUrl,
                selected:
                  typeof parentTitle === 'string' ? [{ ID: parentId, Title: parentTitle }] : [],
              },
            }}
            value={parentId}
            onChange={(value) => chooseParent(Number(value))}
            onBlur={() => undefined}
            message={null}
            describedBy={undefined}
          />
        )}
      </fieldset>
      {types.error ? (
        <p role="alert" className="alert alert-danger">
          {types.error.message}
        </p>
      ) : null}
      {types.data && items.length === 0 ? (
        <p>{_t('CMS.NO_PAGE_TYPES', 'No page can be added here.')}</p>
      ) : null}
      {items.length > 0 && (
        <fieldset>
          <legend>
            {_t('SilverStripe\\CMS\\Controllers\\CMSMain.ChoosePageType', 'Choose page type')}
          </legend>
          {items.map((item) => (
            <ChoiceRadio
              key={item.className}
              id={`${id}-type-${item.className}`}
              name={`${id}-type`}
              label={item.title}
              description={item.description}
              isChecked={item.className === type}
              onChoose={() => setChosenType(item.className)}
            />
          ))}
        </fieldset>
      )}
      <div>
        <label id={`${id}-name-label`} htmlFor={`${id}-name`}>
          {_t('SilverStripe\\CMS\\Model\\SiteTree.PAGETITLE', 'Page name')}
        </label>
        <input
          id={`${id}-name`}
          type="text"
          aria-labelledby={`${id}-name-label`}
          className="form-control"
          value={name}
          // Text typed while the create runs would be lost when the new page opens
          readOnly={create.isPending}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      {errors.length > 0 && (
        <div role="alert" className="alert alert-danger">
          <ul>
            {errors.map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="add-page__actions">
        {type !== null && (
          <button type="submit" className="btn btn-primary" disabled={create.isPending}>
            {_t('SilverStripe\\CMS\\Controllers\\CMSMain.Create', 'Create')}
          </button>
        )}
        <Link className="btn btn-secondary" to={route}>
          {_t('SilverStripe\\CMS\\Controllers\\CMSMain.Cancel', 'Cancel')}
        </Link>
      </div>
    </form>
  );
};

export default AddPage;
