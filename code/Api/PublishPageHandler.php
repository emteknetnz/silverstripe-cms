<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Operations\RecordOperationHandler;
use SilverStripe\Admin\Api\Records\RecordRepresenter;
use SilverStripe\Core\Injector\Injectable;

/**
 * The publish operation: writes the page and the records it owns to the live stage.
 */
class PublishPageHandler implements RecordOperationHandler
{
    use Injectable;

    public function handle(ApiContext $context, array $data): array
    {
        if (!$context->getRecord()->publishRecursive()) {
            throw new ApiException(422, 'operation_failed', _t(__CLASS__ . '.FAILED', 'The page could not be published.'));
        }
        return RecordRepresenter::singleton()->representWritten($context);
    }
}
