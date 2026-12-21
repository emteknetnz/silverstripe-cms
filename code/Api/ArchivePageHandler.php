<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\Operations\RecordOperationHandler;
use SilverStripe\Core\Injector\Injectable;

/**
 * The archive operation: removes the page, and the pages below it, from both stages.
 */
class ArchivePageHandler implements RecordOperationHandler
{
    use Injectable;

    public function handle(ApiContext $context, array $data): array
    {
        $record = $context->getRecord();
        // doArchive() deletes the record, which clears its ID
        $id = (int) $record->ID;
        $record->doArchive();
        return ['id' => $id];
    }
}
