<?php

namespace SilverStripe\CMS\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use stdClass;

class PageActionsTest extends PageApiTestCase
{
    public function testPublishWritesThePageToTheLiveStageAndAnswersTheRecord(): void
    {
        $page = $this->createPage('Draft');
        $this->actAs('administrator');
        $response = $this->sendAction($page, 'publish', null, 'record', true);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertEquals($page->ID, $body['ID']);
        $this->assertSame('published', $body['meta']['status']);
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
        $response = $this->sendAction($page, 'publish', null, 'record', true);
        $this->assertStatus(200, $response);
        $this->assertSame('published', $this->decode($response)['meta']['status']);
        $this->assertSame('New', $this->storedLive($page->ID)->Title);
    }

    public static function provideActionRefusedForAUserWhoCannotEditThePage(): array
    {
        return [
            'publish' => ['action' => 'publish'],
            'unpublish' => ['action' => 'unpublish'],
            'archive' => ['action' => 'archive'],
        ];
    }

    #[DataProvider('provideActionRefusedForAUserWhoCannotEditThePage')]
    public function testActionRefusedForAUserWhoCannotEditThePage(string $action): void
    {
        $page = $this->createPublishedPage('Locked', 0, ['CanEditType' => 'OnlyTheseUsers']);
        $this->actAs('editor');
        $response = $this->sendAction($page, $action);
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame('Locked', $this->storedDraft($page->ID)->Title);
        $this->assertSame('Locked', $this->storedLive($page->ID)->Title);
    }

    public static function provideActionOnAHiddenOrMissingPageIsNotFound(): array
    {
        return [
            'publish hidden' => ['action' => 'publish', 'isHidden' => true],
            'archive hidden' => ['action' => 'archive', 'isHidden' => true],
            'duplicate hidden' => ['action' => 'duplicate', 'isHidden' => true],
            'move hidden' => ['action' => 'move', 'isHidden' => true],
            'publish missing' => ['action' => 'publish', 'isHidden' => false],
        ];
    }

    #[DataProvider('provideActionOnAHiddenOrMissingPageIsNotFound')]
    public function testActionOnAHiddenOrMissingPageIsNotFound(string $action, bool $isHidden): void
    {
        $id = $isHidden ? $this->createHiddenPage('Hidden')->ID : 999999;
        $this->actAs('editor');
        $body = $action === 'move' ? ['ParentID' => 0] : new stdClass();
        $response = $this->sendAction($id, $action, $body);
        $this->assertSingleError(404, 'not_found', $response);
    }

    public static function provideActionOnTheLiveStageIsBadRequest(): array
    {
        return [
            'publish' => ['action' => 'publish'],
            'unpublish' => ['action' => 'unpublish'],
            'archive' => ['action' => 'archive'],
            'duplicate' => ['action' => 'duplicate'],
            'move' => ['action' => 'move'],
        ];
    }

    #[DataProvider('provideActionOnTheLiveStageIsBadRequest')]
    public function testActionOnTheLiveStageIsBadRequest(string $action): void
    {
        $page = $this->createPublishedPage('Live');
        $this->actAs('administrator');
        $before = $this->snapshotOf([$page]);
        $body = $action === 'move' ? ['ParentID' => 0] : new stdClass();
        $response = $this->sendAction($page, $action, $body, 'record', false, '?stage=Live');
        $this->assertSingleError(400, 'invalid_stage', $response);
        $this->assertSame($before, $this->snapshotOf([$page]));
        $this->assertSame('Live', $this->storedLive($page->ID)->Title);
    }

    public function testUnpublishRemovesThePageFromTheLiveStageAndAnswersTheRecord(): void
    {
        $page = $this->createPublishedPage('Live');
        $this->actAs('administrator');
        $response = $this->sendAction($page, 'unpublish', null, 'record', true);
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
        $response = $this->sendAction($page, 'unpublish');
        $this->assertSingleError(422, 'not_published', $response);
        $this->assertSame($before, $this->snapshotOf([$page]));
    }

    public function testArchiveRemovesThePageAndThePagesBelowItFromBothStagesAndAnswers204(): void
    {
        $top = $this->createPublishedPage('Top');
        $child = $this->createPublishedPage('Child', $top->ID);
        $grandchild = $this->createPublishedPage('Grandchild', $child->ID);
        $other = $this->createPublishedPage('Other');
        $this->actAs('administrator');
        $response = $this->sendAction($top, 'archive', null, 'record', true);
        $this->assertStatus(204, $response);
        $this->assertSame('', (string) $response->getBody());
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
        $response = $this->send('POST', PageActionsTest::ROOT . ':archive', ['ids' => [$first->ID, $second->ID]], 'batch-action-result', true);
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

    public function testPageRecordCarriesACanFlagForEachPageActionAndTheApiRootListsThem(): void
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
        $actions = $this->decode($response)['modules']['cms']['resources']['pages']['actions'];
        foreach ($names as $name) {
            $this->assertContains($name, $actions);
        }
    }
}
