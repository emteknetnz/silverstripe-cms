<?php

namespace SilverStripe\CMS\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use stdClass;

class PageOperationsTest extends PageApiTestCase
{
    public function testPublishWritesThePageToTheLiveStageAndAnswersTheRecord(): void
    {
        $page = $this->createPage('Draft');
        $this->actAs('administrator');
        $response = $this->sendOperation($page, 'publish', null, 'record', true);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertEquals($page->ID, $body['ID']);
        $this->assertSame('published', $body['meta']['status']);
        $this->assertSame($body['meta']['etag'], $response->getHeader('ETag'));
        $this->assertNotNull($this->storedLive($page->ID));
        $this->assertSame('Draft', $this->storedLive($page->ID)->Title);
    }

    public function testPublishOfAPageWithDraftChangesMakesItPublishedAgain(): void
    {
        $page = $this->createPublishedPage('Old');
        $draft = $this->storedDraft($page->ID);
        $draft->Title = 'New';
        $draft->write();
        $this->actAs('administrator');
        $this->assertSame('modified', $this->decode($this->send('GET', $this->pageUrl($page)))['meta']['status']);
        $response = $this->sendOperation($page, 'publish', null, 'record', true);
        $this->assertStatus(200, $response);
        $this->assertSame('published', $this->decode($response)['meta']['status']);
        $this->assertSame('New', $this->storedLive($page->ID)->Title);
    }

    public function testRollbackToTheLiveVersionBringsBackThePublishedTitle(): void
    {
        $page = $this->createPublishedPage('Published title');
        $draft = $this->storedDraft($page->ID);
        $draft->Title = 'Draft title';
        $draft->write();
        $this->actAs('administrator');
        $live = $this->storedLive($page->ID);
        $before = [$live->Title, (int) $live->Version, $live->LastEdited];
        $read = $this->decode($this->send('GET', $this->pageUrl($page)));
        $this->assertSame('modified', $read['meta']['status']);
        $this->assertSame($before[1], $read['meta']['versioned']['liveVersion']);
        $response = $this->sendOperation($page, 'rollback', ['version' => $read['meta']['versioned']['liveVersion']]);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame('Published title', $body['Title']);
        $this->assertSame('modified', $body['meta']['status']);
        $this->assertSame($before[1], $body['meta']['versioned']['liveVersion']);
        $this->assertSame('Published title', $this->storedDraft($page->ID)->Title);
        $live = $this->storedLive($page->ID);
        $this->assertSame($before, [$live->Title, (int) $live->Version, $live->LastEdited]);
    }

    public static function provideOperationRefusedForAUserWhoCannotEditThePage(): array
    {
        return [
            'publish' => ['operation' => 'publish'],
            'unpublish' => ['operation' => 'unpublish'],
            'archive' => ['operation' => 'archive'],
        ];
    }

    #[DataProvider('provideOperationRefusedForAUserWhoCannotEditThePage')]
    public function testOperationRefusedForAUserWhoCannotEditThePage(string $operation): void
    {
        $page = $this->createPublishedPage('Locked', 0, ['CanEditType' => 'OnlyTheseUsers']);
        $this->actAs('editor');
        $response = $this->sendOperation($page, $operation);
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame('Locked', $this->storedDraft($page->ID)->Title);
        $this->assertSame('Locked', $this->storedLive($page->ID)->Title);
    }

    public static function provideOperationOnAHiddenOrMissingPageIsNotFound(): array
    {
        return [
            'publish hidden' => ['operation' => 'publish', 'isHidden' => true],
            'archive hidden' => ['operation' => 'archive', 'isHidden' => true],
            'duplicate hidden' => ['operation' => 'duplicate', 'isHidden' => true],
            'move hidden' => ['operation' => 'move', 'isHidden' => true],
            'publish missing' => ['operation' => 'publish', 'isHidden' => false],
        ];
    }

    #[DataProvider('provideOperationOnAHiddenOrMissingPageIsNotFound')]
    public function testOperationOnAHiddenOrMissingPageIsNotFound(string $operation, bool $isHidden): void
    {
        $id = $isHidden ? $this->createHiddenPage('Hidden')->ID : 999999;
        $this->actAs('editor');
        $body = $operation === 'move' ? ['ParentID' => 0] : new stdClass();
        $response = $this->sendOperation($id, $operation, $body);
        $this->assertSingleError(404, 'not_found', $response);
    }

    public static function provideOperationOnTheLiveStageIsBadRequest(): array
    {
        return [
            'publish' => ['operation' => 'publish'],
            'unpublish' => ['operation' => 'unpublish'],
            'archive' => ['operation' => 'archive'],
            'duplicate' => ['operation' => 'duplicate'],
            'move' => ['operation' => 'move'],
        ];
    }

    #[DataProvider('provideOperationOnTheLiveStageIsBadRequest')]
    public function testOperationOnTheLiveStageIsBadRequest(string $operation): void
    {
        $page = $this->createPublishedPage('Live');
        $this->actAs('administrator');
        $before = $this->snapshotOf([$page]);
        $body = $operation === 'move' ? ['ParentID' => 0] : new stdClass();
        $response = $this->sendOperation($page, $operation, $body, 'record', false, '?stage=Live');
        $this->assertSingleError(400, 'invalid_stage', $response);
        $this->assertSame($before, $this->snapshotOf([$page]));
        $this->assertSame('Live', $this->storedLive($page->ID)->Title);
    }

    public function testUnpublishRemovesThePageFromTheLiveStageAndAnswersTheRecord(): void
    {
        $page = $this->createPublishedPage('Live');
        $this->actAs('administrator');
        $response = $this->sendOperation($page, 'unpublish', null, 'record', true);
        $this->assertStatus(200, $response);
        $this->assertSame('draft', $this->decode($response)['meta']['status']);
        $this->assertNull($this->storedLive($page->ID));
        $this->assertSame('Live', $this->storedDraft($page->ID)->Title);
    }

    public function testUnpublishOfAPageThatIsNotPublishedIsNotPublished(): void
    {
        $page = $this->createPage('Draft');
        $this->actAs('administrator');
        $before = $this->snapshotOf([$page]);
        $response = $this->sendOperation($page, 'unpublish');
        $this->assertSingleError(422, 'not_published', $response);
        $this->assertSame($before, $this->snapshotOf([$page]));
    }

    public function testArchiveRemovesThePageAndThePagesBelowItFromBothStagesAndAnswersItsId(): void
    {
        $top = $this->createPublishedPage('Top');
        $child = $this->createPublishedPage('Child', $top->ID);
        $grandchild = $this->createPublishedPage('Grandchild', $child->ID);
        $other = $this->createPublishedPage('Other');
        $this->actAs('administrator');
        $response = $this->sendOperation($top, 'archive', null, 'removed-record', true);
        $this->assertStatus(200, $response);
        $this->assertSame(['id' => (int) $top->ID], $this->decode($response));
        foreach ([$top, $child, $grandchild] as $page) {
            $this->assertNull($this->storedDraft($page->ID));
            $this->assertNull($this->storedLive($page->ID));
        }
        $this->assertNotNull($this->storedDraft($other->ID));
        $this->assertNotNull($this->storedLive($other->ID));
    }

    public function testBatchArchiveListsTheArchivedPagesUnderRemoved(): void
    {
        $first = $this->createPublishedPage('A');
        $second = $this->createPublishedPage('B');
        $this->actAs('administrator');
        $response = $this->send('POST', PageOperationsTest::ROOT . ':archive', ['ids' => [$first->ID, $second->ID]], 'batch-operation-result', true);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame([], $body['items']);
        $removed = $body['removed'];
        sort($removed);
        $this->assertEquals([$first->ID, $second->ID], $removed);
        $this->assertSame([], $body['errors']);
        foreach ([$first, $second] as $page) {
            $this->assertNull($this->storedDraft($page->ID));
            $this->assertNull($this->storedLive($page->ID));
        }
    }

    public function testPageRecordCarriesACanFlagForEachPageOperationAndTheApiRootListsThem(): void
    {
        $open = $this->createPublishedPage('Open');
        $locked = $this->createPublishedPage('Locked', 0, ['CanEditType' => 'OnlyTheseUsers']);
        $names = ['publish', 'unpublish', 'archive', 'duplicate', 'move'];
        $this->actAs('editor');
        $can = $this->decode($this->send('GET', $this->pageUrl($open)))['meta']['can'];
        foreach ($names as $name) {
            $this->assertArrayHasKey($name, $can);
            $this->assertTrue($can[$name]);
        }
        $can = $this->decode($this->send('GET', $this->pageUrl($locked)))['meta']['can'];
        $this->assertFalse($can['publish']);
        $this->assertFalse($can['unpublish']);
        $this->assertFalse($can['archive']);
        $this->assertTrue($can['duplicate']);
        $this->actAs('administrator');
        $response = $this->send('GET', 'admin/api', null, 'api-root');
        $this->assertStatus(200, $response);
        $operations = $this->decode($response)['modules']['cms']['resources']['pages']['operations'];
        foreach ($names as $name) {
            $this->assertContains($name, $operations);
        }
    }
}
