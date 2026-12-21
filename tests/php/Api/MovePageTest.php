<?php

namespace SilverStripe\CMS\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use ReflectionClass;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\CMS\Model\RedirectorPage;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\CMS\Model\VirtualPage;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\ORM\Hierarchy\Hierarchy;
use stdClass;

class MovePageTest extends PageApiTestCase
{
    private function sendMove(SiteTree|int $page, array $body, bool $writesLive = false): HTTPResponse
    {
        return $this->sendOperation($page, 'move', $body === [] ? new stdClass() : $body, 'record', $writesLive);
    }

    private function createTargetWithChildren(string ...$titles): SiteTree
    {
        $target = $this->createPage('Target');
        foreach ($titles as $title) {
            $this->createPage($title, $target->ID);
        }
        return $target;
    }

    private function childByTitle(SiteTree $parent, string $title): SiteTree
    {
        return $this->draftPages()->filter(['ParentID' => $parent->ID, 'Title' => $title])->first();
    }

    private function schemaFieldOf(array $schemaAnswer, string $name): ?array
    {
        $pending = $schemaAnswer['schema']['fields'];
        while ($pending) {
            $candidate = array_shift($pending);
            if (rtrim($candidate['name'], '[]') === $name) {
                return $candidate;
            }
            array_push($pending, ...($candidate['children'] ?? []));
        }
        return null;
    }

    public function testMoveToAnotherParentPutsThePageLastAndWritesTheDraftOnly(): void
    {
        $target = $this->createPublishedPage('Target');
        $this->createPublishedPage('A', $target->ID);
        $this->createPublishedPage('B', $target->ID);
        $mover = $this->createPublishedPage('Mover');
        $this->actAs('editor');
        $response = $this->sendMove($mover, ['ParentID' => $target->ID]);
        $this->assertStatus(200, $response);
        $body = $this->decode($response);
        $this->assertEquals($mover->ID, $body['ID']);
        $this->assertSame('modified', $body['meta']['status']);
        $this->assertEquals($target->ID, $this->storedDraft($mover->ID)->ParentID);
        $this->assertSame(['A', 'B', 'Mover'], $this->childTitles($target->ID));
        $this->assertEquals(0, $this->storedLive($mover->ID)->ParentID);
    }

    public static function provideMoveWithSortRenumbersTheSiblings(): array
    {
        return [
            'second' => ['sort' => 2, 'expected' => ['A' => 1, 'Mover' => 2, 'B' => 3, 'C' => 4]],
            'first' => ['sort' => 1, 'expected' => ['Mover' => 1, 'A' => 2, 'B' => 3, 'C' => 4]],
            'past the end' => ['sort' => 99, 'expected' => ['A' => 1, 'B' => 2, 'C' => 3, 'Mover' => 4]],
        ];
    }

    #[DataProvider('provideMoveWithSortRenumbersTheSiblings')]
    public function testMoveWithSortRenumbersTheSiblings(int $sort, array $expected): void
    {
        $target = $this->createTargetWithChildren('A', 'B', 'C');
        $mover = $this->createPage('Mover');
        $this->actAs('editor');
        $response = $this->sendMove($mover, ['ParentID' => $target->ID, 'Sort' => $sort]);
        $this->assertStatus(200, $response);
        $actual = [];
        foreach ($this->draftPages()->filter('ParentID', $target->ID) as $child) {
            $actual[$child->Title] = (int) $child->Sort;
        }
        $this->assertEquals($expected, $actual);
    }

    public static function provideMoveWithAfterPlacesThePage(): array
    {
        return [
            'after first' => ['after' => 'A', 'expected' => ['A', 'Mover', 'Hidden', 'B']],
            'after last' => ['after' => 'B', 'expected' => ['A', 'Hidden', 'B', 'Mover']],
            'first' => ['after' => null, 'expected' => ['Mover', 'A', 'Hidden', 'B']],
        ];
    }

    #[DataProvider('provideMoveWithAfterPlacesThePage')]
    public function testMoveWithAfterPlacesThePage(?string $after, array $expected): void
    {
        $target = $this->createPage('Target');
        $children = [];
        $children['A'] = $this->createPage('A', $target->ID);
        $children['Hidden'] = $this->createHiddenPage('Hidden', $target->ID);
        $children['B'] = $this->createPage('B', $target->ID);
        $mover = $this->createPage('Mover');
        $this->actAs('editor');
        $afterID = $after === null ? 0 : $children[$after]->ID;
        $response = $this->sendMove($mover, ['ParentID' => $target->ID, 'After' => $afterID]);
        $this->assertStatus(200, $response);
        $this->assertSame($expected, $this->childTitles($target->ID));
    }

    public function testMoveWithinTheSameParentWithAfterZeroPutsThePageFirst(): void
    {
        $target = $this->createTargetWithChildren('A', 'B', 'C');
        $this->actAs('editor');
        $response = $this->sendMove($this->childByTitle($target, 'C'), ['ParentID' => $target->ID, 'After' => 0]);
        $this->assertStatus(200, $response);
        $this->assertSame(['C', 'A', 'B'], $this->childTitles($target->ID));
    }

    public static function provideMoveWithinTheSameParentMakesAPublishedPageModified(): array
    {
        return [
            'after' => ['body' => ['After' => 0]],
            'sort' => ['body' => ['Sort' => 1]],
        ];
    }

    #[DataProvider('provideMoveWithinTheSameParentMakesAPublishedPageModified')]
    public function testMoveWithinTheSameParentMakesAPublishedPageModified(array $body): void
    {
        $target = $this->createPublishedPage('Target');
        $this->createPublishedPage('A', $target->ID);
        $mover = $this->createPublishedPage('Mover', $target->ID);
        $liveSort = $this->storedLive($mover->ID)->Sort;
        $this->actAs('editor');
        $response = $this->sendMove($mover, ['ParentID' => $target->ID] + $body);
        $this->assertStatus(200, $response);
        $this->assertSame('modified', $this->decode($response)['meta']['status']);
        $this->assertSame(['Mover', 'A'], $this->childTitles($target->ID));
        $this->assertEquals($liveSort, $this->storedLive($mover->ID)->Sort);
    }

    public function testABadAfterIsOneValidationErrorWithOneMessageForEveryReason(): void
    {
        $target = $this->createTargetWithChildren('A');
        $hidden = $this->createHiddenPage('Hidden', $target->ID);
        $elsewhere = $this->createPage('Elsewhere');
        $mover = $this->createPage('Mover');
        $this->actAs('editor');
        $before = $this->snapshotOf([$target, $hidden, $mover, $this->childByTitle($target, 'A')]);
        $afters = ['x', 1.5, $elsewhere->ID, $hidden->ID, $mover->ID];
        $messages = [];
        foreach ($afters as $after) {
            $response = $this->sendMove($mover, ['ParentID' => $target->ID, 'After' => $after]);
            $error = $this->assertSingleError(422, 'validation_failed', $response, 'After');
            $messages[] = $error['value'];
        }
        $this->assertCount(1, array_unique($messages));
        $this->assertSame($before, $this->snapshotOf([$target, $hidden, $mover, $this->childByTitle($target, 'A')]));
    }

    public function testAfterWithSortIsAValidationErrorOnAfter(): void
    {
        $target = $this->createTargetWithChildren('A');
        $mover = $this->createPage('Mover');
        $this->actAs('editor');
        $before = $this->snapshotOf([$target, $mover, $this->childByTitle($target, 'A')]);
        $response = $this->sendMove($mover, ['ParentID' => $target->ID, 'Sort' => 1, 'After' => $this->childByTitle($target, 'A')->ID]);
        $this->assertSingleError(422, 'validation_failed', $response, 'After');
        $this->assertSame($before, $this->snapshotOf([$target, $mover, $this->childByTitle($target, 'A')]));
    }

    public static function provideMoveRefusesABadBody(): array
    {
        return [
            'sort zero' => ['body' => ['ParentID' => '{T}', 'Sort' => 0], 'code' => 'validation_failed', 'field' => 'Sort'],
            'sort string' => ['body' => ['ParentID' => '{T}', 'Sort' => '2'], 'code' => 'validation_failed', 'field' => 'Sort'],
            'parent not a number' => ['body' => ['ParentID' => 'abc'], 'code' => 'validation_failed', 'field' => 'ParentID'],
            'no parent' => ['body' => [], 'code' => 'validation_failed', 'field' => 'ParentID'],
            'other key' => ['body' => ['ParentID' => '{T}', 'Title' => 'X'], 'code' => 'field_not_writable', 'field' => 'Title'],
        ];
    }

    #[DataProvider('provideMoveRefusesABadBody')]
    public function testMoveRefusesABadBody(array $body, string $code, string $field): void
    {
        $target = $this->createPage('Target');
        $mover = $this->createPage('Mover');
        $this->actAs('editor');
        $before = $this->snapshotOf([$target, $mover]);
        $body = array_map(fn ($value) => $value === '{T}' ? $target->ID : $value, $body);
        $response = $this->sendMove($mover, $body);
        $this->assertSingleError(422, $code, $response, $field);
        $this->assertSame($before, $this->snapshotOf([$target, $mover]));
    }

    public function testMoveBelowItsOwnChildIsInvalidParent(): void
    {
        $mover = $this->createPage('Mover');
        $kid = $this->createPage('Kid', $mover->ID);
        $this->actAs('administrator');
        $response = $this->sendMove($mover, ['ParentID' => $kid->ID]);
        $this->assertSingleError(422, 'invalid_parent', $response);
        $this->assertEquals(0, $this->storedDraft($mover->ID)->ParentID);
        $this->assertEquals($mover->ID, $this->storedDraft($kid->ID)->ParentID);
    }

    protected function tearDown(): void
    {
        $this->resetAllowedChildrenCache();
        parent::tearDown();
    }

    private function resetAllowedChildrenCache(): void
    {
        (new ReflectionClass(Hierarchy::class))->setStaticPropertyValue('cache_allowedChildren', []);
    }

    public static function provideMoveToAnInvalidParentIsRefused(): array
    {
        return [
            'itself' => ['case' => 'itself'],
            'grandchild' => ['case' => 'grandchild'],
            'type not allowed' => ['case' => 'type not allowed'],
            'cannot be root' => ['case' => 'cannot be root'],
        ];
    }

    #[DataProvider('provideMoveToAnInvalidParentIsRefused')]
    public function testMoveToAnInvalidParentIsRefused(string $case): void
    {
        $pages = [];
        switch ($case) {
            case 'itself':
                $mover = $this->createPage('Mover');
                $pages = [$mover];
                $parentID = $mover->ID;
                break;
            case 'grandchild':
                $mover = $this->createPage('Mover');
                $kid = $this->createPage('Kid', $mover->ID);
                $deep = $this->createPage('Deep', $kid->ID);
                $pages = [$mover, $kid, $deep];
                $parentID = $deep->ID;
                break;
            case 'type not allowed':
                // Hierarchy caches the allowed children of each class for the life of the process
                $this->resetAllowedChildrenCache();
                Config::modify()->set(RedirectorPage::class, 'allowed_children', [VirtualPage::class]);
                $redirector = $this->createPage('Redirector', 0, RedirectorPage::class);
                $mover = $this->createPage('Mover');
                $pages = [$redirector, $mover];
                $parentID = $redirector->ID;
                break;
            default:
                Config::modify()->set(VirtualPage::class, 'can_be_root', false);
                $source = $this->createPage('Source');
                $holder = $this->createPage('Holder');
                $mover = $this->createPage('Mover', $holder->ID, VirtualPage::class, ['CopyContentFromID' => $source->ID]);
                $pages = [$source, $holder, $mover];
                $parentID = 0;
        }
        $this->actAs('administrator');
        $before = $this->snapshotOf($pages);
        $response = $this->sendMove($mover, ['ParentID' => $parentID]);
        $this->assertSingleError(422, 'invalid_parent', $response);
        $this->assertSame($before, $this->snapshotOf($pages));
    }

    public function testAParentThatDoesNotExistOrThatTheUserCannotViewIsOneValidationErrorOnParentID(): void
    {
        $mover = $this->createPage('Mover');
        $hidden = $this->createHiddenPage('Hidden');
        $this->actAs('editor');
        $before = $this->snapshotOf([$mover, $hidden]);
        $missing = $this->assertSingleError(422, 'validation_failed', $this->sendMove($mover, ['ParentID' => 999999]), 'ParentID');
        $notViewable = $this->assertSingleError(422, 'validation_failed', $this->sendMove($mover, ['ParentID' => $hidden->ID]), 'ParentID');
        $this->assertSame($missing['value'], $notViewable['value']);
        $this->assertSame($before, $this->snapshotOf([$mover, $hidden]));
    }

    public function testAParentTheUserMayNotAddChildrenToIsForbidden(): void
    {
        $locked = $this->createPage('Locked', 0, \Page::class, ['CanEditType' => 'OnlyTheseUsers']);
        $mover = $this->createPage('Mover');
        $this->actAs('editor');
        $before = $this->snapshotOf([$locked, $mover]);
        $response = $this->sendMove($mover, ['ParentID' => $locked->ID]);
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame($before, $this->snapshotOf([$locked, $mover]));
    }

    public static function provideRootMoveNeedsTopLevelPermission(): array
    {
        return [
            'to the root' => ['toRoot' => true],
            'from the root' => ['toRoot' => false],
        ];
    }

    #[DataProvider('provideRootMoveNeedsTopLevelPermission')]
    public function testRootMoveNeedsTopLevelPermission(bool $toRoot): void
    {
        $this->setSiteConfig('Anyone', 'LoggedInUsers', ['CanCreateTopLevelType' => 'OnlyTheseUsers']);
        if ($toRoot) {
            $holder = $this->createPage('Holder');
            $mover = $this->createPage('Mover', $holder->ID);
            $pages = [$holder, $mover];
            $body = ['ParentID' => 0];
        } else {
            $mover = $this->createPage('Mover');
            $target = $this->createPage('Target');
            $pages = [$mover, $target];
            $body = ['ParentID' => $target->ID];
        }
        $this->actAs('editor');
        $before = $this->snapshotOf($pages);
        $response = $this->sendMove($mover, $body);
        $this->assertSingleError(403, 'forbidden', $response);
        $this->assertSame($before, $this->snapshotOf($pages));
    }

    public static function provideMoveRefusedWithoutReorganiseOrEdit(): array
    {
        return [
            'viewer without reorganise' => ['role' => 'viewer', 'isLocked' => false, 'field' => 'ParentID'],
            'editor who cannot edit' => ['role' => 'editor', 'isLocked' => true, 'field' => null],
        ];
    }

    #[DataProvider('provideMoveRefusedWithoutReorganiseOrEdit')]
    public function testMoveRefusedWithoutReorganiseOrEdit(string $role, bool $isLocked, ?string $field): void
    {
        $mover = $this->createPage('Mover', 0, \Page::class, $isLocked ? ['CanEditType' => 'OnlyTheseUsers'] : []);
        $target = $this->createPage('Target');
        $this->actAs($role);
        $before = $this->snapshotOf([$mover, $target]);
        $response = $this->sendMove($mover, ['ParentID' => $target->ID]);
        $this->assertSingleError(403, 'forbidden', $response, $field);
        $this->assertSame($before, $this->snapshotOf([$mover, $target]));
    }

    public function testTheSettingsVariantsReadOnlyParentIDDoesNotStopTheMove(): void
    {
        $mover = $this->createPage('Mover');
        $target = $this->createPage('Target');
        $this->actAs('editor');
        $schemaResponse = $this->apiGet($this->pageUrl($mover, '/schema?variant=settings'), 'form-schema');
        $this->assertStatus(200, $schemaResponse);
        $field = $this->schemaFieldOf($this->decode($schemaResponse), 'ParentID');
        $this->assertNotNull($field);
        $this->assertTrue($field['readOnly']);
        $response = $this->sendMove($mover, ['ParentID' => $target->ID]);
        $this->assertStatus(200, $response);
        $this->assertEquals($target->ID, $this->storedDraft($mover->ID)->ParentID);
        $response = $this->send('PATCH', $this->pageUrl($mover, '?variant=settings'), ['ParentID' => 0]);
        $this->assertSingleError(422, 'field_not_writable', $response, 'ParentID');
        $this->assertEquals($target->ID, $this->storedDraft($mover->ID)->ParentID);
    }

    public function testAMoveWithAfterRunsTheSameNumberOfQueriesForTwoSiblingsAndForTen(): void
    {
        $target = $this->createTargetWithChildren('S1', 'S2');
        $warm = $this->createPage('Warm');
        $small = $this->createPage('Small');
        $warmAgain = $this->createPage('Warm again');
        $large = $this->createPage('Large');
        $this->actAs('editor');
        $afterID = $this->childByTitle($target, 'S1')->ID;
        $response = $this->sendMove($warm, ['ParentID' => $target->ID, 'After' => $afterID]);
        $this->assertStatus(200, $response);
        $response = $this->sendMove($small, ['ParentID' => $target->ID, 'After' => $afterID]);
        $this->assertStatus(200, $response);
        $smallCount = $this->queryCountOf($response);
        for ($index = 1; $index <= 5; $index++) {
            $this->createPage("Extra $index", $target->ID);
        }
        $response = $this->sendMove($warmAgain, ['ParentID' => $target->ID, 'After' => $afterID]);
        $this->assertStatus(200, $response);
        $response = $this->sendMove($large, ['ParentID' => $target->ID, 'After' => $afterID]);
        $this->assertStatus(200, $response);
        $this->assertGreaterThan(0, $smallCount);
        $this->assertSame($smallCount, $this->queryCountOf($response));
    }
}
