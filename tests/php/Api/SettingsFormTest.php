<?php

namespace SilverStripe\CMS\Tests\Api;

use Page;
use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\CMS\Tests\Api\SettingsFormTest\ShowWhenDataExtension;
use SilverStripe\Security\Group;
use SilverStripe\Security\Member;
use SilverStripe\Security\Permission;

class SettingsFormTest extends PageApiTestCase
{
    private const SETTINGS = '?variant=settings';

    private const PICKERS = [
        'ViewerGroups' => ['field' => 'CanViewType', 'values' => ['OnlyTheseUsers']],
        'ViewerMembers' => ['field' => 'CanViewType', 'values' => ['OnlyTheseMembers']],
        'EditorGroups' => ['field' => 'CanEditType', 'values' => ['OnlyTheseUsers']],
        'EditorMembers' => ['field' => 'CanEditType', 'values' => ['OnlyTheseMembers']],
    ];

    private const INHERITED = 'The inherited rule is: ';

    private function readSchema(SiteTree $page): array
    {
        $url = $this->pageUrl($page, '/schema' . SettingsFormTest::SETTINGS);
        $response = $this->send('GET', $url, null, 'form-schema');
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    private function walkFields(array $fields): array
    {
        $all = [];
        foreach ($fields as $field) {
            $all[] = $field;
            $all = array_merge($all, $this->walkFields($field['children'] ?? []));
        }
        return $all;
    }

    private function schemaFields(array $answer): array
    {
        return array_column($this->walkFields($answer['schema']['fields']), null, 'name');
    }

    private function logInWithPermissions(string $email, array $codes): void
    {
        $group = Group::create(['Title' => "Group of $email"]);
        $group->write();
        foreach ($codes as $code) {
            Permission::grant($group->ID, $code);
        }
        $member = Member::create(['Email' => $email]);
        $member->write();
        $group->Members()->add($member);
        $this->logInAs($member);
    }

    public static function providePickerNamesItsChoice(): array
    {
        $rows = [];
        foreach (SettingsFormTest::PICKERS as $name => $showWhen) {
            $rows[$name] = [
                'name' => $name,
                'showWhen' => $showWhen,
            ];
        }
        return $rows;
    }

    #[DataProvider('providePickerNamesItsChoice')]
    public function testPickerNamesItsChoice(string $name, array $showWhen): void
    {
        $page = $this->createPage('Home');
        $this->actAs('administrator');
        $field = $this->schemaFields($this->readSchema($page))[$name];
        $this->assertEquals($showWhen, $field['data']['showWhen'] ?? null);
        $this->assertSame('list', $field['data']['picker']['kind']);
        $this->assertSame($name, $field['data']['picker']['context']['relation']);
        $this->assertSame('ApiMultiPicker', $field['component']);
        $this->assertFalse($field['readOnly']);
    }

    public function testNoOtherFieldHasShowWhen(): void
    {
        $page = $this->createPage('Home');
        $this->actAs('administrator');
        $names = [];
        foreach ($this->walkFields($this->readSchema($page)['schema']['fields']) as $field) {
            if (array_key_exists('showWhen', $field['data'] ?? [])) {
                $names[] = $field['name'];
            }
        }
        sort($names);
        $this->assertSame(['EditorGroups', 'EditorMembers', 'ViewerGroups', 'ViewerMembers'], $names);
    }

    public function testEditableFormKeepsOtherDataBesideShowWhen(): void
    {
        SiteTree::add_extension(ShowWhenDataExtension::class);
        $page = $this->createPage('Home');
        $this->actAs('administrator');
        $data = $this->schemaFields($this->readSchema($page))['ClassName']['data'];
        $this->assertSame('keep me', $data['note'] ?? null);
        $this->assertEquals(['field' => 'ShowInMenus', 'values' => ['1']], $data['showWhen'] ?? null);
    }

    public function testReadOnlyFormKeepsShowWhen(): void
    {
        $this->setSiteConfig('Anyone', 'OnlyTheseUsers');
        $page = $this->createPage('Home');
        $this->logInWithPermissions('granter@example.com', ['CMS_ACCESS_CMSMain', 'SITETREE_GRANT_ACCESS']);
        $fields = $this->schemaFields($this->readSchema($page));
        foreach (SettingsFormTest::PICKERS as $name => $showWhen) {
            $this->assertArrayHasKey($name, $fields);
            $this->assertTrue($fields[$name]['readOnly']);
            $this->assertEquals($showWhen, $fields[$name]['data']['showWhen'] ?? null);
        }
    }

    public static function provideInheritedRuleIsNamed(): array
    {
        return [
            'site config' => [
                'siteView' => 'LoggedInUsers',
                'siteEdit' => 'OnlyTheseUsers',
                'ancestors' => 0,
                'view' => 'Logged-in users',
                'edit' => 'Only these groups (choose from list)',
            ],
            'parent' => [
                'siteView' => 'LoggedInUsers',
                'siteEdit' => 'LoggedInUsers',
                'ancestors' => 1,
                'view' => 'Anyone',
                'edit' => 'Only these users (choose from list)',
            ],
            'grandparent' => [
                'siteView' => 'LoggedInUsers',
                'siteEdit' => 'LoggedInUsers',
                'ancestors' => 2,
                'view' => 'Anyone',
                'edit' => 'Only these users (choose from list)',
            ],
        ];
    }

    #[DataProvider('provideInheritedRuleIsNamed')]
    public function testInheritedRuleIsNamed(
        string $siteView,
        string $siteEdit,
        int $ancestors,
        string $view,
        string $edit
    ): void {
        $this->setSiteConfig($siteView, $siteEdit);
        $inherit = ['CanViewType' => 'Inherit', 'CanEditType' => 'Inherit'];
        $parentID = 0;
        if ($ancestors > 0) {
            $rule = ['CanViewType' => 'Anyone', 'CanEditType' => 'OnlyTheseMembers'];
            $parentID = (int) $this->createPage('Rule', 0, Page::class, $rule)->ID;
        }
        if ($ancestors > 1) {
            $parentID = (int) $this->createPage('Between', $parentID, Page::class, $inherit)->ID;
        }
        $page = $this->createPage('Under', $parentID, Page::class, $inherit);
        $this->actAs('administrator');
        $fields = $this->schemaFields($this->readSchema($page));
        $this->assertSame(SettingsFormTest::INHERITED . $view, $fields['CanViewType']['description']);
        $this->assertSame(SettingsFormTest::INHERITED . $edit, $fields['CanEditType']['description']);
    }

    public static function provideOwnRuleHasNoDescription(): array
    {
        return [
            'own view rule' => [
                'viewType' => 'LoggedInUsers',
                'editType' => 'Inherit',
                'view' => null,
                'edit' => SettingsFormTest::INHERITED . 'Logged-in users',
            ],
            'own edit rule' => [
                'viewType' => 'Inherit',
                'editType' => 'OnlyTheseUsers',
                'view' => SettingsFormTest::INHERITED . 'Anyone',
                'edit' => null,
            ],
        ];
    }

    #[DataProvider('provideOwnRuleHasNoDescription')]
    public function testOwnRuleHasNoDescription(string $viewType, string $editType, ?string $view, ?string $edit): void
    {
        $rule = ['CanViewType' => $viewType, 'CanEditType' => $editType];
        $page = $this->createPage('Home', 0, Page::class, $rule);
        $this->actAs('administrator');
        $fields = $this->schemaFields($this->readSchema($page));
        $this->assertSame($view, $fields['CanViewType']['description']);
        $this->assertSame($edit, $fields['CanEditType']['description']);
    }

    public function testUserWithoutGrantAccessSeesTheRuleAndThePickersOfTheSavedChoice(): void
    {
        $inherit = ['CanViewType' => 'Inherit', 'CanEditType' => 'Inherit'];
        $inheriting = $this->createPage('Inheriting', 0, Page::class, $inherit);
        $own = ['CanViewType' => 'OnlyTheseUsers', 'CanEditType' => 'OnlyTheseMembers'];
        $closed = $this->createPage('Closed', 0, Page::class, $own);
        $codes = ['CMS_ACCESS_CMSMain', 'SITETREE_VIEW_ALL', 'SITETREE_EDIT_ALL'];
        $this->logInWithPermissions('editor@example.com', $codes);
        $fields = $this->schemaFields($this->readSchema($inheriting));
        $this->assertSame([], array_intersect(array_keys(SettingsFormTest::PICKERS), array_keys($fields)));
        $this->assertTrue($fields['CanViewType']['readOnly']);
        $this->assertTrue($fields['CanEditType']['readOnly']);
        $this->assertSame(SettingsFormTest::INHERITED . 'Anyone', $fields['CanViewType']['description']);
        $this->assertSame(SettingsFormTest::INHERITED . 'Logged-in users', $fields['CanEditType']['description']);
        $answer = $this->readSchema($closed);
        $fields = $this->schemaFields($answer);
        foreach (['ViewerGroups', 'EditorMembers'] as $name) {
            $this->assertArrayHasKey($name, $fields);
            $this->assertTrue($fields[$name]['readOnly']);
            $this->assertEquals(SettingsFormTest::PICKERS[$name], $fields[$name]['data']['showWhen'] ?? null);
        }
        $this->assertArrayNotHasKey('ViewerMembers', $fields);
        $this->assertArrayNotHasKey('EditorGroups', $fields);
        $values = array_column($answer['state']['fields'], 'value', 'name');
        $this->assertSame('OnlyTheseUsers', $values['CanViewType']);
        $this->assertSame('OnlyTheseMembers', $values['CanEditType']);
        $this->assertNull($fields['CanViewType']['description']);
        $this->assertNull($fields['CanEditType']['description']);
    }

    public function testServerTakesAValueOfAPickerThatTheChoiceHides(): void
    {
        $page = $this->createPage('Home', 0, Page::class, ['CanViewType' => 'Anyone']);
        $group = Group::create(['Title' => 'Reviewers']);
        $group->write();
        $this->actAs('administrator');
        $body = ['ViewerGroups' => [(int) $group->ID]];
        $response = $this->send('PATCH', $this->pageUrl($page, SettingsFormTest::SETTINGS), $body);
        $this->assertStatus(200, $response);
        $answer = $this->decode($response);
        $this->assertSame('Anyone', $answer['CanViewType']);
        $this->assertSame([(int) $group->ID], $answer['ViewerGroups']);
    }
}
