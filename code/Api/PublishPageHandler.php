<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Core\Injector\Injectable;

/**
 * The publish action: writes the page and the records it owns to the live stage.
 */
class PublishPageHandler
{
    use Injectable;

    public function handle(ApiContext $context, array $data): mixed
    {
        if (!$context->getRecord()->publishRecursive()) {
            throw new ApiException(422, 'action_failed', _t(__CLASS__ . '.FAILED', 'The page could not be published.'));
        }
        return null;
    }
}
