<?php

namespace SilverStripe\CMS\Tests\Api;

use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\CMS\Forms\AnchorSelectorField;

class AnchorSelectorFieldTest extends PageApiTestCase
{
    protected $usesDatabase = true;

    private const URL = 'admin/api/admin/forms/editor-anchor-link/schema';

    private const FILE = 'silverstripe/cms/client/dist/esm/fields/AnchorSelectorField.js';

    public function testTheAnchorFormServesTheFieldWithItsComponentFileAndNoAddress(): void
    {
        $this->actAs('editor');
        $response = $this->send('GET', AnchorSelectorFieldTest::URL, null, 'form-schema');
        $this->assertStatus(200, $response);
        $fields = array_column($this->decode($response)['schema']['fields'], null, 'name');
        $this->assertStringContainsString(AnchorSelectorFieldTest::FILE, $fields['Anchor']['componentFile'] ?? '');
        $data = AnchorSelectorField::create('Anchor')->getSchemaDataDefaults()['data'];
        $this->assertArrayNotHasKey('endpoint', $data);
    }
}
