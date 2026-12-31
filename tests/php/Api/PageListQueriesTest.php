<?php

namespace SilverStripe\CMS\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Api\Records\RecordRepresenter;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\CMS\Api\MemoisedRootPermissionChecker;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Security\Group;
use SilverStripe\Security\Member;
use SilverStripe\Security\Permission;
use SilverStripe\SiteConfig\SiteConfig;
use SilverStripe\Versioned\RecursiveStagesService;

class PageListQueriesTest extends PageApiTestCase
{
    private const ROOT_LIST = '?filter[ParentID]=0';

    private function readList(string $query = PageListQueriesTest::ROOT_LIST): HTTPResponse
    {
        $response = $this->apiGet(PageApiTestCase::ROOT . $query, 'paged-list');
        $this->assertStatus(200, $response);
        return $response;
    }

    private function readItems(string $query = PageListQueriesTest::ROOT_LIST): array
    {
        return $this->decode($this->readList($query))['items'];
    }

    private function readEditAnswers(): array
    {
        return array_map(fn (array $item) => $item['meta']['can']['edit'], $this->readItems());
    }

    private function findRoleGroup(string $role): Group
    {
        return Group::get()->find('Title', "Jig $role");
    }

    private function writeEditType(string $editType): void
    {
        $config = SiteConfig::current_site_config();
        $config->CanEditType = $editType;
        $config->write();
    }

    /**
     * The first read warms the caches that do not depend on the rows. The resets drop the ones that do.
     *
     * @return array{0: int, 1: int} The number of items and of queries
     */
    private function measureList(): array
    {
        $this->readList();
        RecursiveStagesService::reset();
        SiteTree::reset();
        $response = $this->readList();
        return [count($this->decode($response)['items']), $this->queryCountOf($response)];
    }

    public static function provideListRunsTheSameQueriesForTwoAndTenRows(): array
    {
        $rows = [];
        foreach (['LoggedInUsers', 'OnlyTheseUsers'] as $editType) {
            foreach (['administrator', 'editor', 'viewer'] as $role) {
                $rows["$role with $editType"] = [
                    'role' => $role,
                    'editType' => $editType,
                ];
            }
        }
        return $rows;
    }

    #[DataProvider('provideListRunsTheSameQueriesForTwoAndTenRows')]
    public function testListRunsTheSameQueriesForTwoAndTenRows(string $role, string $editType): void
    {
        if ($editType === 'OnlyTheseUsers') {
            $this->actAs('editor');
            $this->setSiteConfig('Anyone', $editType);
            $other = Group::create(['Title' => 'Other']);
            $other->write();
            SiteConfig::current_site_config()->EditorGroups()->add($other);
            SiteConfig::current_site_config()->EditorGroups()->add($this->findRoleGroup('editor'));
        }
        $this->actAs($role);
        for ($i = 1; $i <= 2; $i++) {
            $this->createPublishedPage("Row $i");
        }
        [$smallItems, $smallQueries] = $this->measureList();
        for ($i = 3; $i <= 10; $i++) {
            $this->createPublishedPage("Row $i");
        }
        [$largeItems, $largeQueries] = $this->measureList();
        $this->assertSame(2, $smallItems);
        $this->assertSame(10, $largeItems);
        $this->assertGreaterThan(0, $smallQueries);
        $this->assertSame($smallQueries, $largeQueries);
    }

    public function testOnlyTheSingleRecordHasOwnedChanges(): void
    {
        $clean = $this->createPublishedPage('Clean');
        $changed = $this->createPublishedPage('Changed');
        $changed->Title = 'Changed again';
        $changed->write();
        $this->actAs('administrator');
        $items = $this->readItems();
        $this->assertCount(2, $items);
        foreach ($items as $item) {
            $this->assertArrayNotHasKey('ownedChanges', $item['meta']);
        }
        $statuses = array_column(array_map(
            fn (array $item) => ['Title' => $item['Title'], 'status' => $item['meta']['status']],
            $items
        ), 'status', 'Title');
        ksort($statuses);
        $this->assertSame(['Changed again' => 'modified', 'Clean' => 'published'], $statuses);
        $ownedChanges = [];
        foreach ([$clean, $changed] as $page) {
            $response = $this->apiGet($this->pageUrl($page->ID), 'record');
            $this->assertStatus(200, $response);
            $ownedChanges[] = $this->decode($response)['meta']['ownedChanges'];
        }
        $this->assertSame([false, true], $ownedChanges);
    }

    public static function provideRowWithItsOwnRuleKeepsItsOwnAnswer(): array
    {
        return [
            'administrator' => [
                'role' => 'administrator',
                'expected' => [
                    'Inherits' => true,
                    'Viewer group' => true,
                    'Logged in' => true,
                    'Nobody' => true,
                    'Child of inherits' => true,
                    'Child of viewer group' => true,
                ],
            ],
            'editor' => [
                'role' => 'editor',
                'expected' => [
                    'Inherits' => true,
                    'Viewer group' => false,
                    'Logged in' => true,
                    'Nobody' => false,
                    'Child of inherits' => true,
                    'Child of viewer group' => false,
                ],
            ],
            'viewer' => [
                'role' => 'viewer',
                'expected' => [
                    'Inherits' => false,
                    'Viewer group' => true,
                    'Logged in' => true,
                    'Nobody' => false,
                    'Child of inherits' => false,
                    'Child of viewer group' => true,
                ],
            ],
        ];
    }

    #[DataProvider('provideRowWithItsOwnRuleKeepsItsOwnAnswer')]
    public function testRowWithItsOwnRuleKeepsItsOwnAnswer(string $role, array $expected): void
    {
        $this->actAs('editor');
        $this->actAs('viewer');
        $this->setSiteConfig('Anyone', 'OnlyTheseUsers');
        SiteConfig::current_site_config()->EditorGroups()->add($this->findRoleGroup('editor'));
        $inherits = $this->createPage('Inherits');
        $viewerGroup = $this->createPage('Viewer group', 0, \Page::class, ['CanEditType' => 'OnlyTheseUsers']);
        $viewerGroup->EditorGroups()->add($this->findRoleGroup('viewer'));
        $this->createPage('Logged in', 0, \Page::class, ['CanEditType' => 'LoggedInUsers']);
        $this->createPage('Nobody', 0, \Page::class, ['CanEditType' => 'OnlyTheseUsers']);
        $this->createPage('Child of inherits', $inherits->ID);
        $this->createPage('Child of viewer group', $viewerGroup->ID);
        SiteTree::reset();
        $this->actAs($role);
        $items = $this->readItems('');
        $answers = array_column(array_map(
            fn (array $item) => ['Title' => $item['Title'], 'edit' => $item['meta']['can']['edit']],
            $items
        ), 'edit', 'Title');
        ksort($answers);
        ksort($expected);
        $this->assertSame($expected, $answers);
    }

    public function testTwoMembersDoNotShareAnEditAnswer(): void
    {
        $this->actAs('editor');
        $this->setSiteConfig('Anyone', 'OnlyTheseUsers');
        SiteConfig::current_site_config()->EditorGroups()->add($this->findRoleGroup('editor'));
        $this->createPublishedPage('One');
        $this->createPublishedPage('Two');
        $answers = [];
        foreach (['editor', 'viewer', 'editor', 'administrator', 'viewer'] as $role) {
            $this->actAs($role);
            $answers[] = $this->readEditAnswers();
        }
        $this->assertSame([[true, true], [false, false], [true, true], [true, true], [false, false]], $answers);
    }

    public function testChangedSiteConfigIsSeenByTheNextRequest(): void
    {
        $this->createPublishedPage('One');
        $this->createPublishedPage('Two');
        $this->actAs('editor');
        $group = $this->findRoleGroup('editor');
        $answers = [$this->readEditAnswers()];
        $this->writeEditType('OnlyTheseUsers');
        $answers[] = $this->readEditAnswers();
        SiteConfig::current_site_config()->EditorGroups()->add($group);
        $answers[] = $this->readEditAnswers();
        SiteConfig::current_site_config()->EditorGroups()->remove($group);
        $answers[] = $this->readEditAnswers();
        $this->assertSame([[true, true], [false, false], [true, true], [false, false]], $answers);
    }

    private function answerPreparedPage(Member $member): array
    {
        $entry = ResourceRegistry::singleton()->findForClass(SiteTree::class);
        $records = SiteTree::get()->filter('ParentID', 0)->toArray();
        RecordRepresenter::singleton()->prepareListPage($entry, $records, $member);
        $answers = [];
        foreach ($records as $record) {
            $answers[] = $record->canEdit($member);
            $answers[] = $record->canDelete($member);
        }
        $answers[] = SiteTree::singleton()->getPermissionChecker()->canEdit(0, $member);
        return $answers;
    }

    public function testChangedSiteConfigIsSeenInTheSameRequest(): void
    {
        $this->createPublishedPage('One');
        $this->createPublishedPage('Two');
        $this->actAs('editor');
        $member = Member::get()->find('Email', 'jig-editor@example.com');
        $group = $this->findRoleGroup('editor');
        $answers = [$this->answerPreparedPage($member)];
        $this->writeEditType('OnlyTheseUsers');
        $answers[] = $this->answerPreparedPage($member);
        SiteConfig::current_site_config()->EditorGroups()->add($group);
        $answers[] = $this->answerPreparedPage($member);
        SiteConfig::current_site_config()->EditorGroups()->remove($group);
        $answers[] = $this->answerPreparedPage($member);
        $allowed = array_fill(0, 5, true);
        $denied = array_fill(0, 5, false);
        $this->assertSame([$allowed, $denied, $allowed, $denied], $answers);
    }

    public static function provideViewRuleOfTheRootRunsTheSameQueriesForTwoAndTenRows(): array
    {
        return [
            'editor' => [
                'codes' => [],
            ],
            'editor who can edit any page' => [
                'codes' => ['SITETREE_EDIT_ALL'],
            ],
        ];
    }

    #[DataProvider('provideViewRuleOfTheRootRunsTheSameQueriesForTwoAndTenRows')]
    public function testViewRuleOfTheRootRunsTheSameQueriesForTwoAndTenRows(array $codes): void
    {
        $this->actAs('editor');
        foreach ($codes as $code) {
            Permission::grant($this->findRoleGroup('editor')->ID, $code);
        }
        $this->setSiteConfig('OnlyTheseUsers', 'LoggedInUsers');
        $other = Group::create(['Title' => 'Other']);
        $other->write();
        SiteConfig::current_site_config()->ViewerGroups()->add($other);
        SiteConfig::current_site_config()->ViewerGroups()->add($this->findRoleGroup('editor'));
        for ($i = 1; $i <= 2; $i++) {
            $this->createPublishedPage("Row $i");
        }
        [$smallItems, $smallQueries] = $this->measureList();
        for ($i = 3; $i <= 10; $i++) {
            $this->createPublishedPage("Row $i");
        }
        [$largeItems, $largeQueries] = $this->measureList();
        $this->assertSame(2, $smallItems);
        $this->assertSame(10, $largeItems);
        $this->assertGreaterThan(0, $smallQueries);
        $this->assertSame($smallQueries, $largeQueries);
    }

    /**
     * @return array{0: Member, 1: Member, 2: array<int, array<string, mixed>>} The editor, the viewer and two rows
     */
    private function createViewRuleRows(): array
    {
        $this->actAs('editor');
        $this->actAs('viewer');
        $this->setSiteConfig('OnlyTheseUsers', 'LoggedInUsers');
        SiteConfig::current_site_config()->ViewerGroups()->add($this->findRoleGroup('editor'));
        $rows = [];
        foreach (['One', 'Two'] as $title) {
            $page = $this->createPublishedPage($title);
            $rows[] = [
                'ID' => $page->ID,
                'ClassName' => $page->ClassName,
                'CanViewType' => $page->CanViewType,
                'ParentID' => $page->ParentID,
            ];
        }
        $editor = Member::get()->find('Email', 'jig-editor@example.com');
        $viewer = Member::get()->find('Email', 'jig-viewer@example.com');
        return [$editor, $viewer, $rows];
    }

    public function testTwoMembersDoNotShareAViewAnswer(): void
    {
        [$editor, $viewer, $rows] = $this->createViewRuleRows();
        $ids = array_column($rows, 'ID');
        $checker = new MemoisedRootPermissionChecker(
            SiteTree::singleton()->getPermissionChecker()->getDefaultPermissions()
        );
        $rootAnswers = [];
        $rowAnswers = [];
        foreach ([$editor, $viewer, $editor, $viewer] as $member) {
            $rootAnswers[] = $checker->canView($member);
            $rowAnswers[] = SiteTree::singleton()->filterApiViewable($rows, $member);
        }
        $this->assertSame([true, false, true, false], $rootAnswers);
        $this->assertSame([$ids, [], $ids, []], $rowAnswers);
    }

    public function testChangedViewRuleIsSeenInTheSameRequest(): void
    {
        [$editor, , $rows] = $this->createViewRuleRows();
        $ids = array_column($rows, 'ID');
        $this->actAs('editor');
        $root = SiteTree::singleton()->getPermissionChecker()->getDefaultPermissions();
        $group = $this->findRoleGroup('editor');
        $answers = [SiteTree::singleton()->filterApiViewable($rows, $editor)];
        SiteConfig::current_site_config()->ViewerGroups()->remove($group);
        $answers[] = SiteTree::singleton()->filterApiViewable($rows, $editor);
        SiteConfig::current_site_config()->ViewerGroups()->add($group);
        $answers[] = SiteTree::singleton()->filterApiViewable($rows, $editor);
        $this->assertSame([$ids, [], $ids], $answers);
        $this->assertSame($root, SiteTree::singleton()->getPermissionChecker()->getDefaultPermissions());
    }
}
