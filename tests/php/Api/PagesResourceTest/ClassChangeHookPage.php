<?php

namespace SilverStripe\CMS\Tests\Api\PagesResourceTest;

use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Dev\TestOnly;
use SilverStripe\ORM\DataObject;

class ClassChangeHookPage extends SiteTree implements TestOnly
{
    private static string $table_name = 'PagesResourceTest_ClassChangeHookPage';

    public function changeApiClass(string $className): DataObject
    {
        $record = $this->newClassInstance($className);
        $record->MenuTitle = 'Set by changeApiClass';
        return $record;
    }
}
