<?php

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\RecordResolver;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Core\Injector\Injectable;

/**
 * Lists the anchors in a page's Content. Replaces AnchorSelectorField::anchors(), because a field has no URL.
 */
class AnchorsHandler
{
    use Injectable;

    /**
     * @return array{items: string[]}
     */
    public function list(ApiContext $context): array
    {
        $page = $context->getRecord();
        if (!$page instanceof SiteTree) {
            throw RecordResolver::singleton()->createNotFound();
        }
        return ['items' => $page->getAnchorsOnPage()];
    }
}
