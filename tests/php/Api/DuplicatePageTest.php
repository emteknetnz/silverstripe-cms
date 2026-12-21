<?php

namespace SilverStripe\CMS\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\CMS\Api\DuplicatePageHandler;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Core\Config\Config;
use SilverStripe\Versioned\Versioned;
use stdClass;

class DuplicatePageTest extends PageApiTestCase
{
    public function testDuplicateCopiesThePageBelowTheSameParentAsADraftAndAnswersTheCopy(): void
    {
        $parent = $this->createPage('Parent');
        $original = $this->createPublishedPage('Original', $parent->ID, ['URLSegment' => 'original']);
        $kid = $this->createPublishedPage('Kid', $original->ID);
        $this->actAs('administrator');
        $before = $this->snapshotOf([$original, $kid]);
        $response = $this->sendOperation($original, 'duplicate');
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertIsInt($body['ID']);
        $this->assertNotSame($original->ID, $body['ID']);
        $this->assertNull($response->getHeader('Location'));
        $this->assertSame($body['meta']['etag'], $response->getHeader('ETag'));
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
        $response = $this->sendOperation($top, 'duplicate', ['withChildren' => true]);
        $this->assertStatus(200, $response);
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
        $response = $this->sendOperation($page, 'duplicate', $body);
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
        $response = $this->sendOperation($page, 'duplicate');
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
        $response = $this->sendOperation($top, 'duplicate', ['withChildren' => true]);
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
        $response = $this->sendOperation($top, 'duplicate', ['withChildren' => true]);
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame($before, $this->draftCount());
        $response = $this->sendOperation($top, 'duplicate', new stdClass());
        $this->assertStatus(200, $response);
        $this->assertSame($before + 1, $this->draftCount());
    }

    public function testDuplicatePageHandlerHasNoSyncLimitConfig(): void
    {
        $this->assertNull(Config::inst()->get(DuplicatePageHandler::class, 'sync_limit'));
    }

    public function testAPageWithTwoLevelsOfChildrenIsCopiedWholeInOneRequest(): void
    {
        $top = $this->createPage('Top');
        $left = $this->createPage('Left', $top->ID);
        $right = $this->createPage('Right', $top->ID);
        $leftKid = $this->createPage('Left Kid', $left->ID);
        $rightKid = $this->createPage('Right Kid', $right->ID);
        $originalIDs = array_map(fn (SiteTree $page) => (int) $page->ID, [$top, $left, $right, $leftKid, $rightKid]);
        $before = $this->draftCount();
        $this->actAs('editor');
        $response = $this->sendOperation($top, 'duplicate', ['withChildren' => true]);
        $this->assertStatus(200, $response);
        $copyID = $this->decode($response)['ID'];
        $this->assertIsInt($copyID);
        $this->assertNotEquals($top->ID, $copyID);
        $this->assertSame($before + 5, $this->draftCount());
        $this->assertSame(['Left', 'Right'], $this->childTitles($copyID));
        $copiedLeft = $this->draftPages()->filter(['ParentID' => $copyID, 'Title' => 'Left'])->first();
        $copiedRight = $this->draftPages()->filter(['ParentID' => $copyID, 'Title' => 'Right'])->first();
        $this->assertSame(['Left Kid'], $this->childTitles($copiedLeft->ID));
        $this->assertSame(['Right Kid'], $this->childTitles($copiedRight->ID));
        $copiedIDs = [$copyID, (int) $copiedLeft->ID, (int) $copiedRight->ID];
        foreach ([$copiedLeft, $copiedRight] as $parent) {
            $copiedIDs[] = (int) $this->draftPages()->filter('ParentID', $parent->ID)->first()->ID;
        }
        $this->assertSame([], array_intersect($copiedIDs, $originalIDs));
        $this->assertNull($this->storedLive($copyID));
    }
}
