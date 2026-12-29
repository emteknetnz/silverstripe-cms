<?php

namespace SilverStripe\CMS\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Tests\Contract\ApiTestCase;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\CMS\Tests\Api\PageAccessTest\OwnRulePage;
use SilverStripe\Control\Director;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\Core\Config\Config;
use SilverStripe\Security\Group;
use SilverStripe\Security\Member;
use SilverStripe\Security\Permission;
use SilverStripe\Security\SecurityToken;
use SilverStripe\SiteConfig\SiteConfig;
use SilverStripe\Versioned\Versioned;

class PageAccessTest extends ApiTestCase
{
    protected $usesDatabase = true;

    protected static $extra_dataobjects = [OwnRulePage::class];

    protected const ROOT = 'admin/api/cms/pages';

    protected function setUp(): void
    {
        parent::setUp();
        $this->excludeTestOnlySubclasses(SiteTree::class);
        $this->setSiteConfig('Anyone', 'LoggedInUsers');
    }

    protected function setSiteConfig(string $viewType, string $editType): void
    {
        $config = SiteConfig::current_site_config();
        $config->CanViewType = $viewType;
        $config->CanEditType = $editType;
        $config->write();
        SiteTree::reset();
    }

    protected function createPage(string $title, int $parentID = 0, string $class = \Page::class, array $extra = []): SiteTree
    {
        $page = $class::create(['Title' => $title, 'ParentID' => $parentID] + $extra);
        $page->write();
        return $page;
    }

    protected function storedDraft(int $id): ?SiteTree
    {
        return Versioned::get_by_stage(SiteTree::class, Versioned::DRAFT)->byID($id);
    }

    protected function pageUrl(SiteTree|int $page, string $query = ''): string
    {
        return self::ROOT . '/' . ($page instanceof SiteTree ? $page->ID : $page) . $query;
    }

    protected function pageLink(SiteTree|int $page): string
    {
        return Director::baseURL() . $this->pageUrl($page);
    }

    protected function send(
        string $method,
        string $url,
        array|object|null $body = null,
        string $schema = 'record'
    ): HTTPResponse {
        $this->session()->set(SecurityToken::get_default_name(), 'jig-token');
        return $this->apiRequest($method, $url, $schema, $body, ['X-SecurityID' => 'jig-token']);
    }

    protected function decode(HTTPResponse $response): array
    {
        return json_decode((string) $response->getBody(), true);
    }

    protected function readRecord(string $url, string $schema = 'record'): array
    {
        $response = $this->send('GET', $url, null, $schema);
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    protected function assertSingleError(int $status, string $code, HTTPResponse $response, ?string $field = null): void
    {
        $this->assertStatus($status, $response);
        $errors = $this->decode($response)['errors'];
        $this->assertCount(1, $errors);
        $this->assertSame($code, $errors[0]['code']);
        if ($field === null) {
            $this->assertArrayNotHasKey('field', $errors[0]);
        } else {
            $this->assertSame($field, $errors[0]['field']);
        }
    }

    /**
     * Every data field of the schema, not a structural one, searched through the children
     *
     * @return array<string, array>
     */
    protected function schemaFields(array $schemaAnswer): array
    {
        $found = [];
        $pending = $schemaAnswer['schema']['fields'];
        while ($pending) {
            $candidate = array_shift($pending);
            if ($candidate['schemaType'] !== 'Structural') {
                $found[rtrim($candidate['name'], '[]')] = $candidate;
            }
            array_push($pending, ...($candidate['children'] ?? []));
        }
        return $found;
    }

    protected function schemaField(array $schemaAnswer, string $name): array
    {
        $fields = $this->schemaFields($schemaAnswer);
        $this->assertArrayHasKey($name, $fields);
        return $fields[$name];
    }

    private const SETTINGS = '?variant=settings';

    private function siteConfigLink(): string
    {
        return Director::baseURL() . 'admin/api/siteconfig/site-config';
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

    public function testUserWithoutCmsAccessSeesNoPage(): void
    {
        $page = $this->createPage('Public', 0, \Page::class, ['CanViewType' => 'Anyone']);
        $this->actAs('no-permissions');
        $this->assertSingleError(403, 'forbidden', $this->send('GET', PageAccessTest::ROOT, null, 'paged-list'));
        $this->assertSingleError(404, 'not_found', $this->send('GET', $this->pageUrl($page)));
        $this->actAs('viewer');
        $this->assertStatus(200, $this->send('GET', PageAccessTest::ROOT, null, 'paged-list'));
        $this->assertStatus(200, $this->send('GET', $this->pageUrl($page)));
    }

    public function testPageTheMemberMayNotViewAndThePagesBelowItAreLeftOut(): void
    {
        $this->createPage('Open', 0, \Page::class, ['CanViewType' => 'Anyone']);
        $closed = $this->createPage('Closed', 0, \Page::class, ['CanViewType' => 'OnlyTheseUsers']);
        $this->createPage('Under closed', (int) $closed->ID, \Page::class, ['CanViewType' => 'Inherit']);
        $this->actAs('viewer');
        $root = $this->readRecord(PageAccessTest::ROOT . '?filter[ParentID]=0', 'paged-list');
        $this->assertSame(['Open'], array_column($root['items'], 'Title'));
        $this->assertSame(1, $root['total']);
        $below = $this->readRecord(PageAccessTest::ROOT . '?filter[ParentID]=' . $closed->ID, 'paged-list');
        $this->assertSame([], $below['items']);
        $this->assertSame(0, $below['total']);
        $this->actAs('administrator');
        $root = $this->readRecord(PageAccessTest::ROOT . '?filter[ParentID]=0', 'paged-list');
        $titles = array_column($root['items'], 'Title');
        sort($titles);
        $this->assertSame(['Closed', 'Open'], $titles);
        $this->assertSame(2, $root['total']);
    }

    public function testPageClassThatOverridesCanViewIsDecidedByItsOwnCanView(): void
    {
        $entries = Config::inst()->get(ResourceRegistry::class, 'served_classes');
        foreach ($entries as $index => $entry) {
            if ($entry['class'] === SiteTree::class) {
                $entries[$index]['exclude'] = array_values(array_diff($entry['exclude'], [OwnRulePage::class]));
            }
        }
        Config::modify()->set(ResourceRegistry::class, 'served_classes', $entries);
        $this->createPage('Shown', 0, OwnRulePage::class, ['CanViewType' => 'Anyone']);
        $this->createPage('Hidden own rule', 0, OwnRulePage::class, ['CanViewType' => 'Anyone']);
        $this->actAs('viewer');
        $body = $this->readRecord(PageAccessTest::ROOT . '?filter[ParentID]=0', 'paged-list');
        $this->assertSame(['Shown'], array_column($body['items'], 'Title'));
        $this->assertSame(1, $body['total']);
    }

    public function testOrphanedPageIsLeftOutForMemberWithoutViewAll(): void
    {
        $missingID = (int) SiteTree::get()->max('ID') + 1000;
        $this->createPage('Orphan', $missingID, \Page::class, ['CanViewType' => 'Anyone']);
        $this->actAs('viewer');
        $body = $this->readRecord(PageAccessTest::ROOT . '?filter[ParentID]=' . $missingID, 'paged-list');
        $this->assertSame([], $body['items']);
        $this->assertSame(0, $body['total']);
    }

    public function testMetaAccessNamesTheEffectiveRuleAndWhereItComesFrom(): void
    {
        $this->setSiteConfig('LoggedInUsers', 'OnlyTheseUsers');
        $a = $this->createPage('A', 0, \Page::class, ['CanViewType' => 'Anyone', 'CanEditType' => 'Inherit']);
        $b = $this->createPage('B', (int) $a->ID, \Page::class, ['CanViewType' => 'Inherit', 'CanEditType' => 'Inherit']);
        $c = $this->createPage('C', 0, \Page::class, ['CanViewType' => 'Inherit', 'CanEditType' => 'Inherit']);
        $this->actAs('administrator');
        $edit = ['type' => 'OnlyTheseUsers', 'from' => $this->siteConfigLink()];
        $fromA = ['view' => ['type' => 'Anyone', 'from' => $this->pageLink($a)], 'edit' => $edit];
        $fromConfig = ['view' => ['type' => 'LoggedInUsers', 'from' => $this->siteConfigLink()], 'edit' => $edit];
        $this->assertEquals($fromA, $this->readRecord($this->pageUrl($a))['meta']['access']);
        $this->assertEquals($fromA, $this->readRecord($this->pageUrl($b))['meta']['access']);
        $this->assertEquals($fromConfig, $this->readRecord($this->pageUrl($c))['meta']['access']);
        $settings = $this->readRecord($this->pageUrl($b, PageAccessTest::SETTINGS));
        $this->assertEquals($fromA, $settings['meta']['access']);
        $this->assertSame('Inherit', $settings['CanViewType']);
        $this->assertSame('Inherit', $settings['CanEditType']);
        $response = $this->send('GET', PageAccessTest::ROOT . '?filter[ParentID]=' . $a->ID, null, 'paged-list');
        $this->assertStatus(200, $response);
        $rows = array_column($this->decode($response)['items'], 'meta', 'Title');
        $this->assertEquals($fromA, $rows['B']['access']);
    }

    public function testListRowsEachCarryTheirOwnAccessRule(): void
    {
        $own = $this->createPage('Own', 0, \Page::class, ['CanViewType' => 'OnlyTheseUsers', 'CanEditType' => 'OnlyTheseUsers']);
        $this->createPage('Inheriting');
        $this->actAs('administrator');
        $response = $this->send('GET', PageAccessTest::ROOT . '?filter[ParentID]=0', null, 'paged-list');
        $this->assertStatus(200, $response);
        $rows = array_column($this->decode($response)['items'], 'meta', 'Title');
        $this->assertEquals(['type' => 'OnlyTheseUsers', 'from' => $this->pageLink($own)], $rows['Own']['access']['view']);
        $this->assertEquals(['type' => 'OnlyTheseUsers', 'from' => $this->pageLink($own)], $rows['Own']['access']['edit']);
        $this->assertEquals(['type' => 'Anyone', 'from' => $this->siteConfigLink()], $rows['Inheriting']['access']['view']);
        $this->assertEquals(['type' => 'LoggedInUsers', 'from' => $this->siteConfigLink()], $rows['Inheriting']['access']['edit']);
    }

    public function testListRowsEachCarryTheirOwnDeletePermission(): void
    {
        $group = Group::create(['Title' => 'Editors']);
        $group->write();
        Permission::grant($group->ID, 'CMS_ACCESS_CMSMain');
        $member = Member::create(['Email' => 'editor@example.com']);
        $member->write();
        $group->Members()->add($member);
        $mine = $this->createPage('Mine', 0, \Page::class, ['CanViewType' => 'Anyone', 'CanEditType' => 'OnlyTheseUsers']);
        $mine->EditorGroups()->add($group);
        $this->createPage('Theirs', 0, \Page::class, ['CanViewType' => 'Anyone', 'CanEditType' => 'OnlyTheseUsers']);
        $this->logInAs($member);
        $response = $this->send('GET', PageAccessTest::ROOT . '?filter[ParentID]=0', null, 'paged-list');
        $this->assertStatus(200, $response);
        $rows = array_column($this->decode($response)['items'], 'meta', 'Title');
        $this->assertTrue($rows['Mine']['can']['archive']);
        $this->assertFalse($rows['Theirs']['can']['archive']);
        $this->assertFalse($rows['Mine']['can']['delete']);
        $this->assertFalse($rows['Theirs']['can']['delete']);
    }

    public static function provideUserWithoutGrantAccessCannotWriteTheAccessTypes(): array
    {
        return [
            'view type' => [
                'body' => ['CanViewType' => 'LoggedInUsers'],
                'field' => 'CanViewType',
            ],
            'edit type' => [
                'body' => ['CanEditType' => 'LoggedInUsers'],
                'field' => 'CanEditType',
            ],
        ];
    }

    #[DataProvider('provideUserWithoutGrantAccessCannotWriteTheAccessTypes')]
    public function testUserWithoutGrantAccessCannotWriteTheAccessTypes(array $body, string $field): void
    {
        $page = $this->createPage('Home', 0, \Page::class, ['CanViewType' => 'Inherit', 'CanEditType' => 'Inherit', 'ShowInMenus' => true]);
        $this->actAs('editor');
        $url = $this->pageUrl($page, PageAccessTest::SETTINGS);
        $this->assertSingleError(422, 'field_not_writable', $this->send('PATCH', $url, $body), $field);
        $stored = $this->storedDraft($page->ID);
        $this->assertSame('Inherit', $stored->CanViewType);
        $this->assertSame('Inherit', $stored->CanEditType);
        $this->assertStatus(200, $this->send('PATCH', $url, ['ShowInMenus' => false]));
    }

    public function testUserWithGrantAccessWritesTheAccessTypes(): void
    {
        $page = $this->createPage('Home');
        $this->logInWithPermissions('granter@example.com', ['CMS_ACCESS_CMSMain', 'SITETREE_GRANT_ACCESS']);
        $body = ['CanViewType' => 'LoggedInUsers', 'CanEditType' => 'LoggedInUsers'];
        $response = $this->send('PATCH', $this->pageUrl($page, PageAccessTest::SETTINGS), $body);
        $this->assertStatus(200, $response);
        $answer = $this->decode($response);
        $this->assertSame('LoggedInUsers', $answer['CanViewType']);
        $this->assertSame('LoggedInUsers', $answer['CanEditType']);
        $stored = $this->storedDraft($page->ID);
        $this->assertSame('LoggedInUsers', $stored->CanViewType);
        $this->assertSame('LoggedInUsers', $stored->CanEditType);
        $this->assertEquals(['type' => 'LoggedInUsers', 'from' => $this->pageLink($page)], $answer['meta']['access']['view']);
    }

    public function testUserWithoutReorganiseHasNoParentIDInTheSettingsVariant(): void
    {
        $parent = $this->createPage('Parent');
        $child = $this->createPage('Child', (int) $parent->ID);
        $this->logInWithPermissions('writer@example.com', ['CMS_ACCESS_CMSMain']);
        $response = $this->send('GET', $this->pageUrl($child, '/schema' . PageAccessTest::SETTINGS), null, 'form-schema');
        $this->assertStatus(200, $response);
        $fields = $this->schemaFields($this->decode($response));
        $this->assertArrayNotHasKey('ParentID', $fields);
        $this->assertArrayHasKey('ShowInMenus', $fields);
        $this->assertArrayNotHasKey('ParentID', $this->readRecord($this->pageUrl($child, PageAccessTest::SETTINGS)));
    }

    public static function provideUserWhoCannotEditThePageWritesNeitherVariant(): array
    {
        return [
            'content' => [
                'query' => '',
                'body' => ['Title' => 'Changed'],
            ],
            'settings' => [
                'query' => '?variant=settings',
                'body' => ['ShowInMenus' => false],
            ],
        ];
    }

    #[DataProvider('provideUserWhoCannotEditThePageWritesNeitherVariant')]
    public function testUserWhoCannotEditThePageWritesNeitherVariant(string $query, array $body): void
    {
        $this->setSiteConfig('Anyone', 'OnlyTheseUsers');
        $page = $this->createPage('Home', 0, \Page::class, ['ShowInMenus' => true]);
        $this->actAs('viewer');
        $this->assertSingleError(403, 'forbidden', $this->send('PATCH', $this->pageUrl($page, $query), $body));
        $stored = $this->storedDraft($page->ID);
        $this->assertSame('Home', $stored->Title);
        $this->assertEquals(true, $stored->ShowInMenus);
    }
}
