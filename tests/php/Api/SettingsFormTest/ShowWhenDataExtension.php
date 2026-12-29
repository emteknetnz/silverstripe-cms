<?php

namespace SilverStripe\CMS\Tests\Api\SettingsFormTest;

use SilverStripe\Core\Extension;
use SilverStripe\Dev\TestOnly;
use SilverStripe\Forms\FieldList;

class ShowWhenDataExtension extends Extension implements TestOnly
{
    protected function updateApiFormFields(FieldList $fields): void
    {
        $showWhen = ['field' => 'ShowInMenus', 'values' => ['1']];
        $data = ['note' => 'keep me', 'showWhen' => $showWhen];
        $fields->dataFieldByName('ClassName')?->setSchemaData(['data' => $data]);
    }
}
