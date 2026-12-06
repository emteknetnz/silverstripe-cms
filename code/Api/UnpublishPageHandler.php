<?php

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Core\Injector\Injectable;

/**
 * Action unpublish: removes the page from the live stage and keeps the draft.
 */
class UnpublishPageHandler
{
    use Injectable;

    public function handle(ApiContext $context, array $data): void
    {
        if (!$context->getRecord()->doUnpublish()) {
            throw new ApiException(422, 'not_published', 'The page is not published.');
        }
    }
}
