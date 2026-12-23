<?php

namespace SilverStripe\CMS\Tests\Api\PageAccessTest;

use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Dev\TestOnly;

class OwnRulePage extends SiteTree implements TestOnly
{
    private static string $table_name = 'PageAccessTest_OwnRulePage';

    public function canView($member = null)
    {
        if (str_starts_with((string) $this->Title, 'Hidden')) {
            return false;
        }
        return parent::canView($member);
    }
}
