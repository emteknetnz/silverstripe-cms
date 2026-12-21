<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiController;
use SilverStripe\Admin\Api\SubResourceListHandler;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\HTTPRequest;
use SilverStripe\ORM\DataObject;

/**
 * GET /pages/<id>/anchors: the anchor names in the Content of the page, as a client's link field offers them.
 */
class AnchorsHandler implements SubResourceListHandler
{
    public function appliesTo(DataObject $record): bool
    {
        return $record instanceof SiteTree;
    }

    /**
     * @return array{items: string[]}
     */
    public function listSubResource(HTTPRequest $request, ApiContext $context, ApiController $controller): array
    {
        return ['items' => array_values(array_unique($context->getRecord()->getAnchorsOnPage()))];
    }
}
