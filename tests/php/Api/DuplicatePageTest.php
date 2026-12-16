<?php

namespace SilverStripe\CMS\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Api\JobQueue;
use SilverStripe\Admin\Api\JobWork;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\CMS\Api\DuplicatePageHandler;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\CMS\Tests\Api\DuplicatePageTest\RecordingJobQueue;
use SilverStripe\Core\Config\Config;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Security\Security;
use SilverStripe\Versioned\Versioned;
use stdClass;

class DuplicatePageTest extends PageApiTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
        RecordingJobQueue::$calls = [];
    }

    protected function tearDown(): void
    {
        RecordingJobQueue::$calls = [];
        parent::tearDown();
    }

    private function bindRecordingQueue(int $syncLimit): void
    {
        Config::modify()->set(DuplicatePageHandler::class, 'sync_limit', $syncLimit);
        Injector::inst()->registerService(new RecordingJobQueue(), JobQueue::class);
    }

    public function testDuplicateCopiesThePageBelowTheSameParentAsADraftAndAnswers201WithLocation(): void
    {
        $parent = $this->createPage('Parent');
        $original = $this->createPublishedPage('Original', $parent->ID, ['URLSegment' => 'original']);
        $kid = $this->createPublishedPage('Kid', $original->ID);
        $this->actAs('administrator');
        $before = $this->snapshotOf([$original, $kid]);
        $response = $this->sendAction($original, 'duplicate');
        $this->assertStatus(201, $response);
        $body = $this->decode($response);
        $this->assertIsInt($body['ID']);
        $this->assertNotSame($original->ID, $body['ID']);
        $this->assertStringEndsWith('admin/api/cms/pages/' . $body['ID'], $response->getHeader('Location'));
        $copy = $this->storedDraft($body['ID']);
        $this->assertEquals($parent->ID, $copy->ParentID);
        $this->assertSame('Original', $copy->Title);
        $this->assertNotSame('original', $copy->URLSegment);
        $sameSegment = Versioned::get_by_stage(SiteTree::class, Versioned::DRAFT)
            ->filter(['ParentID' => $parent->ID, 'URLSegment' => $copy->URLSegment])
            ->count();
        $this->assertSame(1, $sameSegment);
        $this->assertNull($this->storedLive($copy->ID));
        $this->assertSame('draft', $body['meta']['status']);
        $this->assertSame(0, $this->draftPages()->filter('ParentID', $copy->ID)->count());
        $this->assertSame($before[$original->ID], $this->snapshotOf([$original, $kid])[$original->ID]);
        $this->assertSame($before[$kid->ID], $this->snapshotOf([$original, $kid])[$kid->ID]);
    }

    public function testDuplicateWithChildrenCopiesTheWholeDraftSubtreeInItsShapeAndOrder(): void
    {
        $top = $this->createPage('Top');
        $first = $this->createPage('First', $top->ID);
        $second = $this->createPage('Second', $top->ID);
        $deep = $this->createPage('Deep', $first->ID);
        $originals = [$top, $first, $second, $deep];
        $before = $this->snapshotOf($originals);
        $this->actAs('administrator');
        $response = $this->sendAction($top, 'duplicate', ['withChildren' => true]);
        $this->assertStatus(201, $response);
        $copyID = $this->decode($response)['ID'];
        $this->assertSame(['First', 'Second'], $this->childTitles($copyID));
        $copiedFirst = $this->draftPages()->filter(['ParentID' => $copyID, 'Title' => 'First'])->first();
        $this->assertSame(['Deep'], $this->childTitles($copiedFirst->ID));
        $originalIDs = array_map(fn (SiteTree $page) => (int) $page->ID, $originals);
        $this->assertNotContains((int) $copyID, $originalIDs);
        $this->assertNotContains((int) $copiedFirst->ID, $originalIDs);
        $after = $this->snapshotOf($originals);
        $this->assertSame($before['count'] + 4, $after['count']);
        unset($before['count'], $after['count']);
        $this->assertSame($before, $after);
    }

    public static function provideDuplicateRefusesABadBody(): array
    {
        return [
            'withChildren string' => [
                'body' => ['withChildren' => 'yes'],
                'code' => 'validation_failed',
                'field' => 'withChildren',
            ],
            'withChildren int' => [
                'body' => ['withChildren' => 1],
                'code' => 'validation_failed',
                'field' => 'withChildren',
            ],
            'other key' => [
                'body' => ['Title' => 'X'],
                'code' => 'field_not_writable',
                'field' => 'Title',
            ],
        ];
    }

    #[DataProvider('provideDuplicateRefusesABadBody')]
    public function testDuplicateRefusesABadBody(array $body, string $code, string $field): void
    {
        $page = $this->createPage('Top');
        $this->createPage('Kid', $page->ID);
        $this->actAs('administrator');
        $before = $this->draftCount();
        $response = $this->sendAction($page, 'duplicate', $body);
        $this->assertSingleError(422, $code, $response, $field);
        $this->assertSame($before, $this->draftCount());
    }

    public static function provideDuplicateNeedsCreateAndAddChildren(): array
    {
        return [
            'at the root' => ['atRoot' => true],
            'below a page' => ['atRoot' => false],
        ];
    }

    #[DataProvider('provideDuplicateNeedsCreateAndAddChildren')]
    public function testDuplicateNeedsCreateAndAddChildren(bool $atRoot): void
    {
        $this->setSiteConfig('Anyone', 'OnlyTheseUsers', ['CanCreateTopLevelType' => 'OnlyTheseUsers']);
        $root = $this->createPage('Root');
        $page = $atRoot ? $root : $this->createPage('Below', $root->ID);
        $this->actAs('editor');
        $before = $this->draftCount();
        $response = $this->sendAction($page, 'duplicate');
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame($before, $this->draftCount());
    }

    public function testHiddenChildRefusesTheWholeCopy(): void
    {
        $top = $this->createPage('Top');
        $this->createPage('Seen', $top->ID);
        $this->createHiddenPage('Hidden', $top->ID);
        $this->actAs('editor');
        $before = $this->draftCount();
        $response = $this->sendAction($top, 'duplicate', ['withChildren' => true]);
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame($before, $this->draftCount());
        $this->assertSame(1, $this->draftPages()->filter('Title', 'Top')->count());
    }

    public function testAHiddenPageDeeperDownAlsoRefusesTheCopyAndWithoutWithChildrenItDoesNotMatter(): void
    {
        $top = $this->createPage('Top');
        $middle = $this->createPage('Middle', $top->ID);
        $this->createHiddenPage('Deep', $middle->ID);
        $this->actAs('editor');
        $before = $this->draftCount();
        $response = $this->sendAction($top, 'duplicate', ['withChildren' => true]);
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame($before, $this->draftCount());
        $response = $this->sendAction($top, 'duplicate', new stdClass());
        $this->assertStatus(201, $response);
        $this->assertSame($before + 1, $this->draftCount());
    }

    public function testTheSyncLimitOfDuplicatePageHandlerIs50(): void
    {
        $this->assertSame(50, Config::inst()->get(DuplicatePageHandler::class, 'sync_limit'));
    }

    public function testACopyAboveTheSyncLimitWithABoundJobQueueAnswersTheQueuesResponseAndCopiesNothing(): void
    {
        $this->bindRecordingQueue(2);
        $top = $this->createPage('Top');
        $this->createPage('One', $top->ID);
        $this->createPage('Two', $top->ID);
        $this->actAs('editor');
        $editor = Security::getCurrentUser();
        $before = $this->draftCount();
        $response = $this->sendAction($top, 'duplicate', ['withChildren' => true], 'job');
        $this->assertStatus(202, $response);
        $this->assertSame('/admin/api/admin/jobs/7', $response->getHeader('Location'));
        $this->assertSame($before, $this->draftCount());
        $this->assertCount(1, RecordingJobQueue::$calls);
        [$workClass, $data, $memberID] = RecordingJobQueue::$calls[0];
        $this->assertEquals($editor->ID, $memberID);
        $this->assertTrue(is_a($workClass, JobWork::class, true));
        $result = Injector::inst()->get($workClass)->run($data, $editor);
        $this->assertMatchesRegularExpression('#^/admin/api/cms/pages/\d+$#', $result['target']);
        $newID = (int) substr($result['target'], strlen('/admin/api/cms/pages/'));
        $copy = $this->storedDraft($newID);
        $this->assertNotEquals($top->ID, $copy->ID);
        $this->assertSame('Top', $copy->Title);
        $this->assertEquals(0, $copy->ParentID);
        $this->assertCount(2, $this->childTitles($newID));
        $this->assertSame($before + 3, $this->draftCount());
    }

    public function testACopyOfExactlyTheSyncLimitRunsInTheRequestEvenWithABoundQueue(): void
    {
        $this->bindRecordingQueue(2);
        $top = $this->createPage('Top');
        $this->createPage('One', $top->ID);
        $this->actAs('editor');
        $before = $this->draftCount();
        $response = $this->sendAction($top, 'duplicate', ['withChildren' => true]);
        $this->assertStatus(201, $response);
        $this->assertSame($before + 2, $this->draftCount());
        $this->assertSame([], RecordingJobQueue::$calls);
    }

    public function testWithNoJobQueueBoundACopyAboveTheSyncLimitRunsInTheRequest(): void
    {
        Config::modify()->set(DuplicatePageHandler::class, 'sync_limit', 2);
        $top = $this->createPage('Top');
        $this->createPage('One', $top->ID);
        $this->createPage('Two', $top->ID);
        $this->actAs('editor');
        $before = $this->draftCount();
        $response = $this->sendAction($top, 'duplicate', ['withChildren' => true]);
        $this->assertStatus(201, $response);
        $this->assertSame($before + 3, $this->draftCount());
    }

    public function testTheChecksRunBeforeAPageIsQueued(): void
    {
        $this->bindRecordingQueue(1);
        $top = $this->createPage('Top');
        $this->createHiddenPage('Hidden', $top->ID);
        $this->actAs('editor');
        $before = $this->draftCount();
        $response = $this->sendAction($top, 'duplicate', ['withChildren' => true]);
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame([], RecordingJobQueue::$calls);
        $this->assertSame($before, $this->draftCount());
    }
}
