<?php

namespace SilverStripe\CMS\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\HTTPResponse;

class BatchUnpublishTest extends PageApiTestCase
{
    /**
     * @param SiteTree[] $pages
     * @return int[]
     */
    private function idsOf(array $pages): array
    {
        return array_map(fn (SiteTree $page) => (int) $page->ID, $pages);
    }

    /**
     * @param int[] $ids
     */
    private function unpublish(array $ids): HTTPResponse
    {
        $url = PageApiTestCase::ROOT . ':unpublish';
        return $this->send('POST', $url, ['ids' => $ids], 'batch-operation-result', true);
    }

    /**
     * @return array<int, array{string, int}>
     */
    private function errorsOf(array $body): array
    {
        return array_map(fn (array $error) => [$error['code'], $error['id']], $body['errors']);
    }

    public static function providePublishedParentAndPagesBelowAreThreeItems(): array
    {
        return [
            'parent first' => [
                'order' => [0, 1, 2],
            ],
            'grandchild first' => [
                'order' => [2, 1, 0],
            ],
            'child first' => [
                'order' => [1, 0, 2],
            ],
        ];
    }

    #[DataProvider('providePublishedParentAndPagesBelowAreThreeItems')]
    public function testPublishedParentAndPagesBelowAreThreeItems(array $order): void
    {
        $parent = $this->createPublishedPage('Parent');
        $child = $this->createPublishedPage('Child', $parent->ID);
        $grandchild = $this->createPublishedPage('Grandchild', $child->ID);
        $pages = [$parent, $child, $grandchild];
        $sent = array_map(fn (int $index) => $pages[$index], $order);
        $this->actAs('editor');
        $response = $this->unpublish($this->idsOf($sent));
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame([], $body['errors']);
        $this->assertSame($this->idsOf($sent), array_column($body['items'], 'ID'));
        $this->assertSame([], $body['removed']);
        foreach ($body['items'] as $item) {
            $this->assertSame('draft', $item['meta']['status']);
        }
        foreach ($pages as $page) {
            $this->assertNull($this->storedLive($page->ID));
            $this->assertSame($page->Title, $this->storedDraft($page->ID)->Title);
        }
    }

    public static function provideAPageThatWasADraftIsNotPublished(): array
    {
        return [
            'parent first' => [
                'isParentFirst' => true,
            ],
            'draft child first' => [
                'isParentFirst' => false,
            ],
        ];
    }

    #[DataProvider('provideAPageThatWasADraftIsNotPublished')]
    public function testAPageThatWasADraftIsNotPublished(bool $isParentFirst): void
    {
        $parent = $this->createPublishedPage('Parent');
        $draftChild = $this->createPage('Draft child', $parent->ID);
        $sent = $isParentFirst ? [$parent, $draftChild] : [$draftChild, $parent];
        $this->actAs('editor');
        $response = $this->unpublish($this->idsOf($sent));
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame($this->idsOf([$parent]), array_column($body['items'], 'ID'));
        $this->assertSame('draft', $body['items'][0]['meta']['status']);
        $this->assertCount(1, $body['errors']);
        $this->assertSame('not_published', $body['errors'][0]['code']);
        $this->assertSame('The record is not published.', $body['errors'][0]['value']);
        $this->assertSame((int) $draftChild->ID, $body['errors'][0]['id']);
        $this->assertSame([], $body['removed']);
    }

    public static function provideAPageTheUserMayNotUnpublishIsForbidden(): array
    {
        return [
            'parent first' => [
                'isParentFirst' => true,
            ],
            'locked child first' => [
                'isParentFirst' => false,
            ],
        ];
    }

    #[DataProvider('provideAPageTheUserMayNotUnpublishIsForbidden')]
    public function testAPageTheUserMayNotUnpublishIsForbidden(bool $isParentFirst): void
    {
        $parent = $this->createPublishedPage('Parent');
        $locked = $this->createPublishedPage('Locked', $parent->ID, ['CanEditType' => 'OnlyTheseUsers']);
        $sent = $isParentFirst ? [$parent, $locked] : [$locked, $parent];
        $this->actAs('editor');
        $response = $this->unpublish($this->idsOf($sent));
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame($this->idsOf([$parent]), array_column($body['items'], 'ID'));
        $this->assertSame([['forbidden', (int) $locked->ID]], $this->errorsOf($body));
    }

    public function testARefusedParentTakesNothingOffTheLiveStage(): void
    {
        $parent = $this->createPublishedPage('Locked parent', 0, ['CanEditType' => 'OnlyTheseUsers']);
        $openChild = $this->createPublishedPage('Open child', $parent->ID, ['CanEditType' => 'LoggedInUsers']);
        $draftChild = $this->createPage('Draft child', $parent->ID);
        $draftChild->CanEditType = 'LoggedInUsers';
        $draftChild->write();
        $this->actAs('editor');
        $response = $this->unpublish($this->idsOf([$parent, $openChild, $draftChild]));
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame($this->idsOf([$openChild]), array_column($body['items'], 'ID'));
        $this->assertSame('draft', $body['items'][0]['meta']['status']);
        $this->assertSame(
            [['forbidden', (int) $parent->ID], ['not_published', (int) $draftChild->ID]],
            $this->errorsOf($body)
        );
        $this->assertNotNull($this->storedLive($parent->ID));
    }

    public function testASecondBatchOfTheSamePagesFindsThemUnpublished(): void
    {
        $parent = $this->createPublishedPage('Parent');
        $child = $this->createPublishedPage('Child', $parent->ID);
        $ids = $this->idsOf([$parent, $child]);
        $this->actAs('editor');
        $this->assertStatus(200, $this->unpublish($ids));
        $response = $this->unpublish($ids);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame([], $body['items']);
        $this->assertSame([], $body['removed']);
        $this->assertSame([['not_published', $ids[0]], ['not_published', $ids[1]]], $this->errorsOf($body));
    }

    public function testABatchArchiveOfAParentAndThePagesBelowRemovesAllThree(): void
    {
        $parent = $this->createPublishedPage('Parent');
        $child = $this->createPublishedPage('Child', $parent->ID);
        $grandchild = $this->createPublishedPage('Grandchild', $child->ID);
        $pages = [$parent, $child, $grandchild];
        $this->actAs('administrator');
        $url = PageApiTestCase::ROOT . ':archive';
        $response = $this->send('POST', $url, ['ids' => $this->idsOf($pages)], 'batch-operation-result', true);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertSame($this->idsOf($pages), $body['removed']);
        $this->assertSame([], $body['items']);
        $this->assertSame([], $body['errors']);
        foreach ($pages as $page) {
            $this->assertNull($this->storedDraft($page->ID));
            $this->assertNull($this->storedLive($page->ID));
        }
    }
}
