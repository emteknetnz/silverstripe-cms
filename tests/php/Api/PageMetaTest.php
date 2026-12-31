<?php

namespace SilverStripe\CMS\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\CMS\Model\RedirectorPage;
use SilverStripe\Control\Director;
use SilverStripe\ORM\FieldType\DBDatetime;

class PageMetaTest extends PageApiTestCase
{
    private const ROOT_LIST = '?filter[ParentID]=0';

    private const ARCHIVE = "Warning: This page will be unpublished before being sent to the archive."
        . "\n\nAre you sure you want to proceed?";

    private const ARCHIVE_WITH_CHILDREN = "Warning: This page and all of its child pages will be unpublished"
        . " before being sent to the archive.\n\nAre you sure you want to proceed?";

    private const UNPUBLISH = "Are you sure you want to remove your page from the published site?"
        . "\n\nThis page will still be available in the sitetree as draft.";

    private const HOME_WARNING = 'Warning: This page is the home page. Visitors will not be able to view it.';

    private function readRecord(string $url): array
    {
        $response = $this->send('GET', $url);
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    private function readItems(string $url, string $schema = 'paged-list'): array
    {
        $response = $this->send('GET', $url, null, $schema);
        $this->assertStatus(200, $response);
        return $this->decode($response)['items'];
    }

    public function testRowsAndRecordsCarryTheTypeTitle(): void
    {
        $this->createPage('Plain');
        $this->createPage('Pointer', 0, RedirectorPage::class);
        $this->actAs('administrator');
        $expected = ['Plain' => 'Page', 'Pointer' => 'Redirector Page'];
        $items = $this->readItems(PageApiTestCase::ROOT . PageMetaTest::ROOT_LIST);
        $this->assertSame($expected, array_column(array_map(
            fn (array $item) => ['Title' => $item['Title'], 'type' => $item['meta']['typeTitle'] ?? null],
            $items
        ), 'type', 'Title'));
        foreach ($items as $item) {
            $record = $this->readRecord($this->pageUrl($item['ID']));
            $this->assertSame($expected[$item['Title']], $record['meta']['typeTitle'] ?? null);
        }
    }

    public function testModifiedPageNamesTheSavedDraftAndTheLiveRow(): void
    {
        DBDatetime::set_mock_now('2026-05-01 10:00:00');
        $page = $this->createPublishedPage('About us');
        DBDatetime::set_mock_now('2026-05-02 11:30:00');
        $draft = $this->storedDraft($page->ID);
        $draft->Title = 'About them';
        $draft->write();
        $this->assertSame('about-us', $this->storedDraft($page->ID)->URLSegment);
        $this->actAs('administrator');
        $content = $this->readRecord($this->pageUrl($page));
        $settings = $this->readRecord($this->pageUrl($page, '?variant=settings'));
        $liveVersion = (int) $this->storedLive($page->ID)->Version;
        $expected = [
            'lastEdited' => '2026-05-02 11:30:00',
            'lastPublished' => '2026-05-01 10:00:00',
            'liveVersion' => $liveVersion,
        ];
        $previewUrl = rtrim(Director::absoluteBaseURL(), '/') . '/about-us?stage=Stage&CMSPreview=1';
        $expectedPage = ['previewUrl' => $previewUrl];
        foreach ([$content, $settings] as $read) {
            $this->assertSame($expected, $read['meta']['versioned'] ?? null);
            $this->assertSame($expectedPage, $read['meta']['page'] ?? null);
        }
        $this->assertGreaterThan($liveVersion, (int) $this->storedDraft($page->ID)->Version);
    }

    public function testDraftHasNoPublishDateAndNoLiveVersion(): void
    {
        $page = $this->createPage('Draft');
        $this->actAs('administrator');
        $meta = $this->readRecord($this->pageUrl($page))['meta'];
        $this->assertArrayHasKey('versioned', $meta);
        $this->assertArrayHasKey('lastPublished', $meta['versioned']);
        $this->assertArrayHasKey('liveVersion', $meta['versioned']);
        $this->assertNull($meta['versioned']['lastPublished']);
        $this->assertNull($meta['versioned']['liveVersion']);
        $this->assertSame($this->storedDraft($page->ID)->LastEdited, $meta['versioned']['lastEdited']);
        $response = $this->sendOperation($page, 'publish', null, 'record', true);
        $this->assertStatus(200, $response);
        $published = $this->decode($response)['meta']['versioned'];
        $this->assertSame((int) $this->storedLive($page->ID)->Version, $published['liveVersion']);
        $this->assertSame($this->storedLive($page->ID)->LastEdited, $published['lastPublished']);
    }

    public function testListRowsHaveNoPageKey(): void
    {
        $published = $this->createPublishedPage('Published');
        $draft = $this->createPage('Draft');
        $this->createPage('Child', (int) $published->ID);
        $this->actAs('administrator');
        $roots = $this->readItems(PageApiTestCase::ROOT . PageMetaTest::ROOT_LIST);
        $children = $this->readItems($this->pageUrl($published, '/children'), 'tree-children');
        $body = ['ids' => [(int) $draft->ID]];
        $response = $this->send('POST', PageApiTestCase::ROOT . ':publish', $body, 'batch-operation-result', true);
        $this->assertStatus(200, $response);
        $batch = $this->decode($response)['items'];
        $this->assertCount(2, $roots);
        $this->assertCount(1, $children);
        $this->assertCount(1, $batch);
        foreach (array_merge($roots, $children, $batch) as $item) {
            $this->assertArrayNotHasKey('page', $item['meta']);
            $this->assertArrayNotHasKey('versioned', $item['meta']);
        }
    }

    public function testSchemaOfANewPageHasNoPageKey(): void
    {
        $this->actAs('administrator');
        $url = PageApiTestCase::ROOT . '/new/schema?context[class]=Page&context[parent]=0';
        $response = $this->send('GET', $url, null, 'form-schema');
        $this->assertStatus(200, $response);
        $answer = $this->decode($response);
        $this->assertArrayHasKey('meta', $answer);
        $this->assertArrayNotHasKey('page', $answer['meta']);
        $this->assertArrayNotHasKey('versioned', $answer['meta']);
    }

    public static function provideDeleteOfAPageIsRefused(): array
    {
        return [
            'administrator' => ['role' => 'administrator'],
            'editor' => ['role' => 'editor'],
            'viewer' => ['role' => 'viewer'],
        ];
    }

    #[DataProvider('provideDeleteOfAPageIsRefused')]
    public function testDeleteOfAPageIsRefused(string $role): void
    {
        $page = $this->createPublishedPage('Kept');
        $this->actAs($role);
        $rows = $this->readItems(PageApiTestCase::ROOT . PageMetaTest::ROOT_LIST);
        $record = $this->readRecord($this->pageUrl($page));
        $this->assertFalse($rows[0]['meta']['can']['delete']);
        $this->assertTrue($rows[0]['meta']['can']['archive']);
        $this->assertFalse($record['meta']['can']['delete']);
        $this->assertTrue($record['meta']['can']['archive']);
        $this->assertSingleError(403, 'forbidden', $this->send('DELETE', $this->pageUrl($page)));
        $this->readRecord($this->pageUrl($page));
        $this->assertNotNull($this->storedDraft($page->ID));
        $this->assertNotNull($this->storedLive($page->ID));
    }

    public function testArchiveMessageNamesTheChildPagesWhenThereAreAny(): void
    {
        $alone = $this->createPublishedPage('Alone');
        $parent = $this->createPublishedPage('Parent');
        $this->createPage('Child', (int) $parent->ID);
        $quiet = $this->createPublishedPage('Quiet');
        $this->createHiddenPage('Secret', (int) $quiet->ID);
        $this->actAs('editor');
        $message = fn (int $id) => $this->readRecord($this->pageUrl($id))['meta']['confirm']['archive'] ?? null;
        $this->assertSame(PageMetaTest::ARCHIVE, $message((int) $alone->ID));
        $this->assertSame(PageMetaTest::ARCHIVE_WITH_CHILDREN, $message((int) $parent->ID));
        $this->assertSame(PageMetaTest::ARCHIVE_WITH_CHILDREN, $message((int) $quiet->ID));
    }

    public function testHomePageHasOneWarningForUnpublishAndArchive(): void
    {
        $page = $this->createPublishedPage('Home');
        $this->createPage('Child', (int) $page->ID);
        $this->assertTrue($page->isHomePage());
        $this->actAs('administrator');
        $confirm = $this->readRecord($this->pageUrl($page))['meta']['confirm'] ?? [];
        $this->assertSame(PageMetaTest::HOME_WARNING, $confirm['unpublish'] ?? null);
        $this->assertSame(PageMetaTest::HOME_WARNING, $confirm['archive'] ?? null);
    }

    public function testUnpublishHasAMessageAndPublishHasNone(): void
    {
        $published = $this->createPublishedPage('Published');
        $draft = $this->createPage('Draft');
        $this->actAs('administrator');
        foreach ([$published, $draft] as $page) {
            $confirm = $this->readRecord($this->pageUrl($page))['meta']['confirm'] ?? [];
            $keys = array_keys($confirm);
            sort($keys);
            $this->assertSame(['archive', 'unpublish'], $keys);
            $this->assertSame(PageMetaTest::UNPUBLISH, $confirm['unpublish']);
        }
    }

    public function testListRunsTheSameNumberOfQueriesForTwoRowsAndForTen(): void
    {
        $parent = $this->createPage('Parent');
        $createRows = function (int $from, int $to) use ($parent): void {
            for ($i = $from; $i < $to; $i++) {
                $this->createPage("Row $i", (int) $parent->ID, $i % 2 ? RedirectorPage::class : \Page::class);
            }
        };
        $readCounted = function () use ($parent): array {
            $response = $this->apiGet(PageApiTestCase::ROOT . '?filter[ParentID]=' . $parent->ID, 'paged-list');
            $this->assertStatus(200, $response);
            return [$this->decode($response)['items'], $this->queryCountOf($response)];
        };
        $createRows(0, 2);
        $this->actAs('administrator');
        $readCounted();
        [$small, $smallCount] = $readCounted();
        $createRows(2, 10);
        $readCounted();
        [$large, $largeCount] = $readCounted();
        $this->assertCount(2, $small);
        $this->assertCount(10, $large);
        $this->assertGreaterThan(0, $smallCount);
        $this->assertSame($smallCount, $largeCount);
    }

    private function modifiedPreviewUrl(): string
    {
        $page = $this->createPublishedPage('Live wording');
        $draft = $this->storedDraft($page->ID);
        $draft->Title = 'Draft wording';
        $draft->write();
        $this->actAs('editor');
        $previewUrl = $this->readRecord($this->pageUrl($page))['meta']['page']['previewUrl'] ?? null;
        $this->assertNotNull($previewUrl);
        return $previewUrl;
    }

    public function testCmsEditorSeesTheSavedDraftAtThePreviewAddress(): void
    {
        $response = $this->get($this->modifiedPreviewUrl());
        $this->assertSame(200, $response->getStatusCode());
        $this->assertStringContainsString('Draft wording', $response->getBody());
    }

    public function testVisitorSeesNothingOfTheDraftAtThePreviewAddress(): void
    {
        $previewUrl = $this->modifiedPreviewUrl();
        $this->actAs('anonymous');
        $body = (string) $this->get($previewUrl)->getBody();
        $this->assertStringNotContainsString('Draft wording', $body);
        $this->assertMatchesRegularExpression('#Security/login|type="password"#', $body);
    }
}
