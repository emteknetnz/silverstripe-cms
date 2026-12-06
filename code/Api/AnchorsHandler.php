<?php

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\SubResourceListHandler;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\HTTPRequest;
use SilverStripe\Control\RequestHandler;
use SilverStripe\ORM\DataObject;

/**
 * Lists the anchors in a page's Content. Replaces AnchorSelectorField::anchors(), because a field has no URL.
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
    public function listSubResource(HTTPRequest $request, ApiContext $context, RequestHandler $controller): array
    {
        return ['items' => $context->getRecord()->getAnchorsOnPage()];
    }
}
