<?php

namespace SilverStripe\CMS\Tests\Api\AnchorsTest;

use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Core\Extension;
use SilverStripe\Dev\TestOnly;

/**
 * @extends Extension<SiteTree>
 */
class ExtraAnchorExtension extends Extension implements TestOnly
{
    protected function updateAnchorsOnPage(array &$anchors): void
    {
        if ($this->getOwner()->Title === 'Anchors with extension') {
            array_push($anchors, 'first', 'extra');
        }
    }
}
