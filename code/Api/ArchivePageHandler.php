<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Core\Injector\Injectable;

/**
 * The archive action: removes the page, and the pages below it, from both stages.
 */
class ArchivePageHandler
{
    use Injectable;

    public function handle(ApiContext $context, array $data): mixed
    {
        $context->getRecord()->doArchive();
        return null;
    }
}
