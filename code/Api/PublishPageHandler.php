<?php

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Core\Injector\Injectable;

/**
 * Action publish: writes the page and the records it owns to the live stage.
 */
class PublishPageHandler
{
    use Injectable;

    public function handle(ApiContext $context, array $data): void
    {
        if (!$context->getRecord()->publishRecursive()) {
            throw new ApiException(422, 'publish_failed', 'The page could not be published.');
        }
    }
}
