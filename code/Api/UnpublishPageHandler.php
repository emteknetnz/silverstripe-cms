<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Operations\RecordOperationEndState;
use SilverStripe\Admin\Api\Operations\RecordOperationHandler;
use SilverStripe\Admin\Api\Records\RecordRepresenter;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\ORM\DataObject;

/**
 * The unpublish operation: removes the page from the live stage and keeps the draft.
 */
class UnpublishPageHandler implements RecordOperationHandler, RecordOperationEndState
{
    use Injectable;

    public function handle(ApiContext $context, array $data): array
    {
        if (!$context->getRecord()->doUnpublish()) {
            throw new ApiException(422, 'not_published', _t(__CLASS__ . '.NOT_PUBLISHED', 'The page is not published.'));
        }
        return RecordRepresenter::singleton()->representWritten($context);
    }

    public function isDone(DataObject $record): bool
    {
        return !$record->isPublished();
    }
}
