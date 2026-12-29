<?php

namespace SilverStripe\CMS\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\Admin\Dev\Probe\Probe;
use SilverStripe\Admin\Tests\Contract\ApiTestCase;
use SilverStripe\CMS\Model\RedirectorPage;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\CMS\Model\VirtualPage;
use SilverStripe\CMS\Tests\Api\PagesResourceTest\ClassChangeHookPage;
use SilverStripe\Control\Director;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\ErrorPage\ErrorPage;
use SilverStripe\Security\SecurityToken;
use SilverStripe\SiteConfig\SiteConfig;
use SilverStripe\Versioned\Versioned;

class PagesResourceTest extends ApiTestCase
{
    protected $usesDatabase = true;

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

    protected function readRecord(string $url): array
    {
        $response = $this->send('GET', $url);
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

    protected static $extra_dataobjects = [ClassChangeHookPage::class];

    private const SETTINGS = '?variant=settings';

    private function queryCountOf(HTTPResponse $response): int
    {
        $id = $response->getHeader('X-Request-Id');
        foreach (Probe::collected() as $line) {
            if ($line['type'] === 'request' && ($line['rid'] ?? null) === $id) {
                return $line['queryCount'];
            }
        }
        $this->fail("No request line in the probe for request $id");
    }

    private function readCounted(string $url): array
    {
        $response = $this->apiGet($url, 'paged-list');
        $this->assertStatus(200, $response);
        return [$this->decode($response), $this->queryCountOf($response)];
    }

    private function menuItem(string $code): array
    {
        $response = $this->apiGet('admin/api/admin/menu', 'menu');
        $this->assertStatus(200, $response);
        foreach ($this->decode($response)['items'] as $item) {
            if ($item['code'] === $code) {
                return $item;
            }
        }
        $this->fail("The menu has no item $code");
    }

    public function testMenuSectionListsThePagesResource(): void
    {
        $this->actAs('editor');
        $item = $this->menuItem('SilverStripe-CMS-Controllers-CMSMain');
        $this->assertSame('placeholder', $item['type']);
        $this->assertSame([['name' => 'pages', 'title' => 'Pages', 'singular' => 'Page', 'module' => 'cms']], $item['resources'] ?? null);
    }

    public function testApiRootListsThePagesResourceAndItsCollectionOperation(): void
    {
        $this->actAs('administrator');
        $response = $this->apiGet('admin/api', 'api-root');
        $this->assertStatus(200, $response);
        $pages = $this->decode($response)['modules']['cms']['resources']['pages'] ?? null;
        $this->assertIsArray($pages);
        $this->assertTrue($pages['can']['view']);
        $this->assertContains(['name' => 'suggest-url-segment', 'needsBody' => true], $pages['collectionOperations']);
        $this->actAs('no-permissions');
        $response = $this->apiGet('admin/api', 'api-root');
        $this->assertStatus(200, $response);
        $this->assertArrayNotHasKey('pages', $this->decode($response)['modules']['cms']['resources'] ?? []);
    }

    public function testRootListHoldsLightItemsInSortOrder(): void
    {
        $this->createPage('First', 0, \Page::class, ['Content' => '<p>Body</p>']);
        $this->createPage('Second', 0, \Page::class, ['Content' => '<p>Body</p>']);
        $this->actAs('administrator');
        $response = $this->apiGet(PagesResourceTest::ROOT . '?filter[ParentID]=0', 'paged-list');
        $this->assertStatus(200, $response);
        $items = $this->decode($response)['items'];
        $this->assertSame(['First', 'Second'], array_column($items, 'Title'));
        $expectedKeys = ['ID', 'Title', 'MenuTitle', 'URLSegment', 'ParentID', 'Sort', 'ShowInMenus', 'LastEdited', 'meta', 'links'];
        sort($expectedKeys);
        foreach ($items as $item) {
            $keys = array_keys($item);
            sort($keys);
            $this->assertSame($expectedKeys, $keys);
            $this->assertIsString($item['LastEdited']);
            $this->assertSame([], array_diff(['className', 'status', 'hasChildren', 'access', 'can', 'typeTitle'], array_keys($item['meta'])));
            $this->assertSame([], array_diff(['edit', 'delete', 'addChildren'], array_keys($item['meta']['can'])));
            $this->assertSame('draft', $item['meta']['status']);
        }
    }

    public function testCreatableTypesLeaveOutBaseSiteTreeAndTestOnlyPageTypes(): void
    {
        $this->actAs('administrator');
        $response = $this->apiGet(PagesResourceTest::ROOT . '/types', 'type-list');
        $this->assertStatus(200, $response);
        $classes = array_column($this->decode($response)['items'], 'className');
        sort($classes);
        $expected = [\Page::class, RedirectorPage::class, VirtualPage::class, ErrorPage::class];
        sort($expected);
        $this->assertSame($expected, $classes);
    }

    public function testCreateNamingBaseSiteTreeIsRefusedAndPageCreateIsDraft(): void
    {
        $this->actAs('administrator');
        $before = SiteTree::get()->count();
        $response = $this->send('POST', PagesResourceTest::ROOT, ['ClassName' => SiteTree::class, 'Title' => 'Base']);
        $this->assertSingleError(422, 'class_not_allowed', $response, 'ClassName');
        $this->assertSame($before, SiteTree::get()->count());
        $response = $this->send('POST', PagesResourceTest::ROOT, ['ClassName' => 'Page', 'Title' => 'Fresh']);
        $this->assertStatus(201, $response);
        $body = $this->decode($response);
        $this->assertSame('Page', $body['meta']['className']);
        $this->assertSame('draft', $body['meta']['status']);
        $this->assertNull(Versioned::get_by_stage(SiteTree::class, Versioned::LIVE)->byID($body['ID']));
    }

    public function testPageCreatedWithoutTitleIsNewPageAndKeepsItsSegmentInStepWithARename(): void
    {
        $this->actAs('administrator');
        $response = $this->send('POST', PagesResourceTest::ROOT, ['ClassName' => 'Page']);
        $this->assertStatus(201, $response);
        $page = Versioned::get_by_stage(SiteTree::class, Versioned::DRAFT)->byID($this->decode($response)['ID']);
        $this->assertSame('New Page', $page->Title);
        $this->assertSame('new-page', $page->URLSegment);
        $response = $this->send('PATCH', $this->pageUrl($page), ['Title' => 'Renamed']);
        $this->assertStatus(200, $response);
        $this->assertSame('renamed', $this->decode($response)['URLSegment']);
        $response = $this->send('POST', PagesResourceTest::ROOT, ['ClassName' => 'Page', 'Title' => 'Named']);
        $this->assertSame('Named', $this->decode($response)['Title']);
    }

    public function testOldRowOfBaseSiteTreeIsStillReadAndEdited(): void
    {
        $page = $this->createPage('Old', 0, SiteTree::class);
        $this->actAs('administrator');
        $response = $this->send('GET', $this->pageUrl($page));
        $this->assertStatus(200, $response);
        $this->assertSame(SiteTree::class, $this->decode($response)['meta']['className']);
        $response = $this->send('PATCH', $this->pageUrl($page), ['Title' => 'Older']);
        $this->assertStatus(200, $response);
        $this->assertSame('Older', $this->decode($response)['Title']);
        $this->assertSame('Older', $this->storedDraft($page->ID)->Title);
    }

    public function testEachVariantReadsTheFieldsOfItsOwnForm(): void
    {
        $page = $this->createPage('Home');
        $this->actAs('administrator');
        $content = $this->readRecord($this->pageUrl($page));
        $this->assertArrayHasKey('Title', $content);
        $this->assertArrayHasKey('Content', $content);
        $this->assertArrayNotHasKey('CanViewType', $content);
        $this->assertArrayNotHasKey('ShowInMenus', $content);
        $this->assertSame($this->pageLink($page), $content['links']['self']);
        $settings = $this->readRecord($this->pageUrl($page, PagesResourceTest::SETTINGS));
        $this->assertArrayHasKey('CanViewType', $settings);
        $this->assertArrayHasKey('CanEditType', $settings);
        $this->assertArrayHasKey('ShowInMenus', $settings);
        $this->assertArrayHasKey('ClassName', $settings);
        $this->assertArrayNotHasKey('Title', $settings);
        $this->assertArrayNotHasKey('Content', $settings);
        $this->assertSame($this->pageLink($page) . PagesResourceTest::SETTINGS, $settings['links']['self']);
    }

    public static function provideKeyOfOtherVariantIsRefused(): array
    {
        return [
            'content key in settings' => [
                'query' => '?variant=settings',
                'body' => ['Title' => 'Changed'],
                'field' => 'Title',
            ],
            'settings key in content' => [
                'query' => '',
                'body' => ['ShowInMenus' => false],
                'field' => 'ShowInMenus',
            ],
        ];
    }

    #[DataProvider('provideKeyOfOtherVariantIsRefused')]
    public function testKeyOfOtherVariantIsRefused(string $query, array $body, string $field): void
    {
        $page = $this->createPage('Home', 0, \Page::class, ['ShowInMenus' => true]);
        $this->actAs('administrator');
        $response = $this->send('PATCH', $this->pageUrl($page, $query), $body);
        $this->assertSingleError(422, 'field_not_writable', $response, $field);
        $stored = $this->storedDraft($page->ID);
        $this->assertSame('Home', $stored->Title);
        $this->assertEquals(true, $stored->ShowInMenus);
    }

    public function testEachVariantWritesItsOwnKeys(): void
    {
        $page = $this->createPage('Home', 0, \Page::class, ['ShowInMenus' => true]);
        $this->actAs('administrator');
        $response = $this->send('PATCH', $this->pageUrl($page), ['Title' => 'Changed']);
        $this->assertStatus(200, $response);
        $this->assertSame('Changed', $this->decode($response)['Title']);
        $response = $this->send('PATCH', $this->pageUrl($page, PagesResourceTest::SETTINGS), ['ShowInMenus' => false]);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertEquals(false, $body['ShowInMenus']);
        $this->assertArrayNotHasKey('Title', $body);
        $stored = $this->storedDraft($page->ID);
        $this->assertSame('Changed', $stored->Title);
        $this->assertEquals(false, $stored->ShowInMenus);
    }

    public function testUnknownVariantIsBadRequestOnReadAndWrite(): void
    {
        $page = $this->createPage('Home');
        $this->actAs('administrator');
        $response = $this->send('GET', $this->pageUrl($page, '?variant=nope'));
        $this->assertSingleError(400, 'invalid_variant', $response);
        $response = $this->send('PATCH', $this->pageUrl($page, '?variant=nope'), ['Title' => 'Changed']);
        $this->assertSingleError(400, 'invalid_variant', $response);
        $this->assertSame('Home', $this->storedDraft($page->ID)->Title);
    }

    public function testSettingsVariantServesParentTypeReadOnlyAndParentIDWritable(): void
    {
        $parent = $this->createPage('Parent');
        $child = $this->createPage('Child', $parent->ID);
        $this->actAs('editor');
        $response = $this->apiGet($this->pageUrl($child, '/schema' . PagesResourceTest::SETTINGS), 'form-schema');
        $this->assertStatus(200, $response);
        $schema = $this->decode($response);
        $this->assertFalse($this->schemaField($schema, 'ParentID')['readOnly']);
        $this->assertTrue($this->schemaField($schema, 'ParentType')['readOnly']);
        $this->assertFalse($this->schemaField($schema, 'ShowInMenus')['readOnly']);
        $record = $this->readRecord($this->pageUrl($child, PagesResourceTest::SETTINGS));
        $this->assertEquals($parent->ID, $record['ParentID']);
    }

    public static function providePatchOfReadOnlySettingsFieldIsRefused(): array
    {
        return [
            'parent' => [
                'otherParent' => true,
                'body' => ['ParentID' => null],
                'field' => 'ParentID',
            ],
            'location type' => [
                'otherParent' => false,
                'body' => ['ParentType' => 'root'],
                'field' => 'ParentType',
            ],
        ];
    }

    #[DataProvider('providePatchOfReadOnlySettingsFieldIsRefused')]
    public function testPatchOfReadOnlySettingsFieldIsRefused(bool $otherParent, array $body, string $field): void
    {
        $parent = $this->createPage('Parent');
        $child = $this->createPage('Child', $parent->ID);
        $other = $this->createPage('Other');
        if ($otherParent) {
            $body['ParentID'] = $other->ID;
        }
        $this->actAs('editor');
        $response = $this->send('PATCH', $this->pageUrl($child, PagesResourceTest::SETTINGS), $body);
        $this->assertSingleError(422, 'field_not_writable', $response, $field);
        $this->assertEquals($parent->ID, $this->storedDraft($child->ID)->ParentID);
    }

    public function testPageTypeChangeWritesTheDraftAsTheNewClassAndLeavesLiveAlone(): void
    {
        $page = $this->createPage('Home');
        $page->publishRecursive();
        $versionBefore = $this->storedDraft($page->ID)->Version;
        $this->actAs('administrator');
        $response = $this->send('PATCH', $this->pageUrl($page, PagesResourceTest::SETTINGS), ['ClassName' => RedirectorPage::class]);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame(RedirectorPage::class, $body['meta']['className']);
        $this->assertSame('modified', $body['meta']['status']);
        $draft = $this->storedDraft($page->ID);
        $this->assertInstanceOf(RedirectorPage::class, $draft);
        $this->assertGreaterThan($versionBefore, $draft->Version);
        $this->assertSame(\Page::class, Versioned::get_by_stage(SiteTree::class, Versioned::LIVE)->byID($page->ID)->ClassName);
        $this->assertArrayHasKey('RedirectionType', $this->readRecord($this->pageUrl($page)));
    }

    public function testPageTypeChangeWithAnotherKeyChangesNothing(): void
    {
        $page = $this->createPage('Home', 0, \Page::class, ['ShowInMenus' => true]);
        $this->actAs('administrator');
        $body = ['ClassName' => RedirectorPage::class, 'ShowInMenus' => false];
        $response = $this->send('PATCH', $this->pageUrl($page, PagesResourceTest::SETTINGS), $body);
        $this->assertSingleError(422, 'field_not_writable', $response, 'ShowInMenus');
        $stored = $this->storedDraft($page->ID);
        $this->assertSame(\Page::class, $stored->ClassName);
        $this->assertEquals(true, $stored->ShowInMenus);
    }

    public function testClassNameIsNotWritableInTheContentVariant(): void
    {
        $page = $this->createPage('Home');
        $this->actAs('administrator');
        $response = $this->send('PATCH', $this->pageUrl($page), ['ClassName' => RedirectorPage::class]);
        $this->assertSingleError(422, 'field_not_writable', $response, 'ClassName');
        $this->assertSame(\Page::class, $this->storedDraft($page->ID)->ClassName);
    }

    public static function provideClassThePageMayNotBecomeIsValueNotAllowed(): array
    {
        return [
            'base class' => ['className' => SiteTree::class],
            'unknown class' => ['className' => 'NoSuchPageClass'],
            'excluded TestOnly class' => ['className' => 'SilverStripe\\CMS\\Tests\\Model\\SiteTreeTest_ClassC'],
        ];
    }

    #[DataProvider('provideClassThePageMayNotBecomeIsValueNotAllowed')]
    public function testClassThePageMayNotBecomeIsValueNotAllowed(string $className): void
    {
        $page = $this->createPage('Home');
        $this->actAs('administrator');
        $response = $this->send('PATCH', $this->pageUrl($page, PagesResourceTest::SETTINGS), ['ClassName' => $className]);
        $this->assertSingleError(422, 'value_not_allowed', $response, 'ClassName');
        $this->assertSame(\Page::class, $this->storedDraft($page->ID)->ClassName);
    }

    public function testTheSameClassChangesNothing(): void
    {
        $page = $this->createPage('Home');
        $versionBefore = $this->storedDraft($page->ID)->Version;
        $this->actAs('administrator');
        $response = $this->send('PATCH', $this->pageUrl($page, PagesResourceTest::SETTINGS), ['ClassName' => 'Page']);
        $this->assertStatus(200, $response);
        $this->assertSame('Page', $this->decode($response)['meta']['className']);
        $this->assertSame($versionBefore, $this->storedDraft($page->ID)->Version);
    }

    public function testModelChangeApiClassMakesTheSwap(): void
    {
        $entries = Config::inst()->get(ResourceRegistry::class, 'served_classes');
        foreach ($entries as $index => $entry) {
            if ($entry['class'] === SiteTree::class) {
                $entries[$index]['exclude'] = array_values(array_diff($entry['exclude'], [ClassChangeHookPage::class]));
            }
        }
        Config::modify()->set(ResourceRegistry::class, 'served_classes', $entries);
        $page = $this->createPage('Hooked', 0, ClassChangeHookPage::class);
        $this->actAs('administrator');
        $response = $this->send('PATCH', $this->pageUrl($page, PagesResourceTest::SETTINGS), ['ClassName' => RedirectorPage::class]);
        $this->assertStatus(200, $response);
        $this->assertSame(RedirectorPage::class, $this->decode($response)['meta']['className']);
        $draft = $this->storedDraft($page->ID);
        $this->assertInstanceOf(RedirectorPage::class, $draft);
        $this->assertSame('Set by changeApiClass', $draft->MenuTitle);
        $this->assertSame('Hooked', $draft->Title);
    }

    public function testChangeApiClassIsOnlyOnModelsThatDefineIt(): void
    {
        $this->assertFalse(\Page::create()->hasMethod('changeApiClass'));
        $this->assertTrue(ClassChangeHookPage::create()->hasMethod('changeApiClass'));
    }

    public function testCanAddChildrenIsCanAddChildrenOfThePage(): void
    {
        $this->setSiteConfig('Anyone', 'OnlyTheseUsers');
        $home = $this->createPage('Home');
        $missing = $this->createPage('Missing', 0, ErrorPage::class, ['ErrorCode' => 404]);
        $this->actAs('administrator');
        $this->assertTrue($this->readRecord($this->pageUrl($home))['meta']['can']['addChildren']);
        $this->assertFalse($this->readRecord($this->pageUrl($missing))['meta']['can']['addChildren']);
        $response = $this->apiGet(PagesResourceTest::ROOT . '?filter[ParentID]=0', 'paged-list');
        $this->assertStatus(200, $response);
        $rows = array_column($this->decode($response)['items'], 'meta', 'Title');
        $this->assertTrue($rows['Home']['can']['addChildren']);
        $this->assertFalse($rows['Missing']['can']['addChildren']);
        $this->actAs('viewer');
        $meta = $this->readRecord($this->pageUrl($home))['meta'];
        $this->assertFalse($meta['can']['addChildren']);
        $this->assertFalse($meta['can']['edit']);
    }

    private function suggest(array $body): HTTPResponse
    {
        return $this->send('POST', PagesResourceTest::ROOT . ':suggest-url-segment', $body, 'url-segment');
    }

    public static function provideSuggestUrlSegmentAnswersAUniqueSegmentAmongTheSiblings(): array
    {
        return [
            'no clash below another parent' => [
                'title' => 'About Us',
                'underParent' => true,
                'sendOwnID' => false,
                'expected' => 'about-us',
            ],
            'clash at the root' => [
                'title' => 'About Us',
                'underParent' => false,
                'sendOwnID' => false,
                'expected' => 'about-us-2',
            ],
            'own page does not clash' => [
                'title' => 'About Us',
                'underParent' => false,
                'sendOwnID' => true,
                'expected' => 'about-us',
            ],
            'filtered title' => [
                'title' => 'Hello World!',
                'underParent' => false,
                'sendOwnID' => false,
                'expected' => 'hello-world',
            ],
        ];
    }

    #[DataProvider('provideSuggestUrlSegmentAnswersAUniqueSegmentAmongTheSiblings')]
    public function testSuggestUrlSegmentAnswersAUniqueSegmentAmongTheSiblings(
        string $title,
        bool $underParent,
        bool $sendOwnID,
        string $expected
    ): void {
        $aboutUs = $this->createPage('About Us');
        $parent = $this->createPage('Parent');
        $versionBefore = $this->storedDraft($aboutUs->ID)->Version;
        $count = SiteTree::get()->count();
        $this->actAs('administrator');
        $body = ['Title' => $title, 'ParentID' => $underParent ? (int) $parent->ID : 0];
        if ($sendOwnID) {
            $body['id'] = (int) $aboutUs->ID;
        }
        $response = $this->suggest($body);
        $this->assertStatus(200, $response);
        $this->assertSame(['URLSegment' => $expected], $this->decode($response));
        $this->assertSame($count, SiteTree::get()->count());
        $this->assertSame($versionBefore, $this->storedDraft($aboutUs->ID)->Version);
    }

    public static function provideSuggestUrlSegmentRefusesABadBody(): array
    {
        return [
            'empty title' => [
                'body' => ['Title' => '', 'ParentID' => 0],
                'field' => 'Title',
            ],
            'title not a string' => [
                'body' => ['Title' => 5, 'ParentID' => 0],
                'field' => 'Title',
            ],
            'no title' => [
                'body' => ['ParentID' => 0],
                'field' => 'Title',
            ],
            'parent not a whole number' => [
                'body' => ['Title' => 'X', 'ParentID' => 'abc'],
                'field' => 'ParentID',
            ],
            'no parent' => [
                'body' => ['Title' => 'X'],
                'field' => 'ParentID',
            ],
            'parent that does not exist' => [
                'body' => ['Title' => 'X', 'ParentID' => 999999],
                'field' => 'ParentID',
            ],
            'id not a whole number' => [
                'body' => ['Title' => 'X', 'ParentID' => 0, 'id' => 'abc'],
                'field' => 'id',
            ],
        ];
    }

    #[DataProvider('provideSuggestUrlSegmentRefusesABadBody')]
    public function testSuggestUrlSegmentRefusesABadBody(array $body, string $field): void
    {
        $this->actAs('administrator');
        $this->assertSingleError(422, 'validation_failed', $this->suggest($body), $field);
    }

    public function testSuggestUrlSegmentHidesWhatTheUserCannotView(): void
    {
        $secret = $this->createPage('Secret', 0, \Page::class, ['CanViewType' => 'OnlyTheseUsers']);
        $this->actAs('editor');
        $this->assertSingleError(422, 'validation_failed', $this->suggest(['Title' => 'X', 'ParentID' => (int) $secret->ID]), 'ParentID');
        $this->assertSingleError(404, 'not_found', $this->suggest(['Title' => 'X', 'ParentID' => 0, 'id' => (int) $secret->ID]));
        $this->actAs('no-permissions');
        $this->assertSingleError(403, 'forbidden', $this->suggest(['Title' => 'X', 'ParentID' => 0]));
    }

    public static function provideListRunsTheSameNumberOfQueriesForTwoRowsAndForTen(): array
    {
        return [
            'administrator, parent with its own rule' => [
                'role' => 'administrator',
                'parentViewType' => 'LoggedInUsers',
            ],
            'editor, parent with its own rule' => [
                'role' => 'editor',
                'parentViewType' => 'LoggedInUsers',
            ],
            'editor, rule from the site config' => [
                'role' => 'editor',
                'parentViewType' => 'Inherit',
            ],
        ];
    }

    #[DataProvider('provideListRunsTheSameNumberOfQueriesForTwoRowsAndForTen')]
    public function testListRunsTheSameNumberOfQueriesForTwoRowsAndForTen(string $role, string $parentViewType): void
    {
        $parent = $this->createPage('Parent', 0, \Page::class, ['CanViewType' => $parentViewType]);
        $createRows = function (int $from, int $to) use ($parent): void {
            for ($i = $from; $i < $to; $i++) {
                $this->createPage("Row $i", (int) $parent->ID, \Page::class, ['CanViewType' => 'Inherit', 'CanEditType' => 'Inherit']);
            }
        };
        $url = PagesResourceTest::ROOT . '?filter[ParentID]=' . $parent->ID;
        $createRows(0, 2);
        $this->actAs($role);
        $this->readCounted($url);
        [$small, $smallCount] = $this->readCounted($url);
        $createRows(2, 10);
        $this->readCounted($url);
        [$large, $largeCount] = $this->readCounted($url);
        $this->assertCount(2, $small['items']);
        $this->assertCount(10, $large['items']);
        $this->assertGreaterThan(0, $smallCount);
        $this->assertSame($smallCount, $largeCount);
        foreach ($large['items'] as $item) {
            $this->assertArrayHasKey('access', $item['meta']);
            $this->assertArrayHasKey('addChildren', $item['meta']['can']);
        }
    }
}
