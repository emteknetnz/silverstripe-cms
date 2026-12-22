<?php

namespace SilverStripe\CMS\Tests\Controllers;

use SilverStripe\CMS\Forms\SiteTreeURLSegmentField;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Core\Config\Config;
use SilverStripe\Dev\SapphireTest;
use SilverStripe\Versioned\Versioned;

/**
 * Tests {@see SiteTreeURLSegmentField}
 */
class SiteTreeURLSegmentFieldTest extends SapphireTest
{
    public function testURLSuffix()
    {
        $field = new SiteTreeURLSegmentField('URLSegment');
        $field->setURLSuffix('?foo=bar');
        $this->assertEquals('?foo=bar', $field->getURLSuffix());
        $this->assertEquals('?foo=bar', $field->getAttributes()['data-suffix']);
    }
}
