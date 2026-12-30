<?php

namespace SilverStripe\CMS\Tests\Api;

use Page;
use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Security\Group;
use SilverStripe\SiteConfig\SiteConfig;

class PageTextsTest extends PageApiTestCase
{
    private const INHERITED = 'The inherited rule is: ';

    private const ARCHIVE = "Warning: This page will be unpublished before being sent to the archive.\n\n"
        . 'Are you sure you want to proceed?';

    private const ARCHIVE_WITH_CHILDREN = 'Warning: This page and all of its child pages will be unpublished'
        . " before being sent to the archive.\n\nAre you sure you want to proceed?";

    private const ARCHIVE_DRAFT = "This page will be sent to the archive.\n\nAre you sure you want to proceed?";

    private const HOME_WARNING = 'Warning: This page is the home page. Visitors will not be able to view it.';

    private const INHERIT = ['CanViewType' => 'Inherit', 'CanEditType' => 'Inherit'];

    private function createGroup(string $title): Group
    {
        $group = Group::create(['Title' => $title]);
        $group->write();
        return $group;
    }

    private function readDescriptions(SiteTree $page): array
    {
        $this->actAs('administrator');
        $response = $this->send('GET', $this->pageUrl($page, '/schema?variant=settings'), null, 'form-schema');
        $this->assertStatus(200, $response);
        $descriptions = [];
        $fields = $this->decode($response)['schema']['fields'];
        while ($fields) {
            $field = array_shift($fields);
            $descriptions[$field['name']] = $field['description'] ?? null;
            $fields = array_merge($fields, $field['children'] ?? []);
        }
        return $descriptions;
    }

    private function readArchiveQuestion(SiteTree $page): ?string
    {
        $response = $this->send('GET', $this->pageUrl($page));
        $this->assertStatus(200, $response);
        return $this->decode($response)['meta']['confirm']['archive'] ?? null;
    }

    public static function provideInheritedRuleIsNamed(): array
    {
        return [
            'anyone and logged-in users' => [
                'viewType' => 'Anyone',
                'editType' => 'LoggedInUsers',
                'view' => 'Anyone',
                'edit' => 'Logged-in users',
            ],
            'logged-in users and groups' => [
                'viewType' => 'LoggedInUsers',
                'editType' => 'OnlyTheseUsers',
                'view' => 'Logged-in users',
                'edit' => 'Only these groups: Publishers',
            ],
            'groups and chosen users' => [
                'viewType' => 'OnlyTheseUsers',
                'editType' => 'OnlyTheseMembers',
                'view' => 'Only these groups: Editors, Reviewers',
                'edit' => 'Only chosen users',
            ],
            'chosen users and logged-in users' => [
                'viewType' => 'OnlyTheseMembers',
                'editType' => 'LoggedInUsers',
                'view' => 'Only chosen users',
                'edit' => 'Logged-in users',
            ],
        ];
    }

    #[DataProvider('provideInheritedRuleIsNamed')]
    public function testInheritedRuleIsNamed(string $viewType, string $editType, string $view, string $edit): void
    {
        $this->setSiteConfig($viewType, $editType);
        $config = SiteConfig::current_site_config();
        $reviewers = $this->createGroup('Reviewers');
        $editors = $this->createGroup('Editors');
        $config->ViewerGroups()->add($reviewers);
        $config->ViewerGroups()->add($editors);
        $config->EditorGroups()->add($this->createGroup('Publishers'));
        $page = $this->createPage('Under', 0, Page::class, PageTextsTest::INHERIT);
        $stale = $this->createGroup('Stale');
        $page->ViewerGroups()->add($stale);
        $page->EditorGroups()->add($stale);
        $descriptions = $this->readDescriptions($page);
        $this->assertSame(PageTextsTest::INHERITED . $view, $descriptions['CanViewType']);
        $this->assertSame(PageTextsTest::INHERITED . $edit, $descriptions['CanEditType']);
    }

    public function testRuleInheritedOverTwoLevelsNamesTheGroupsOfThePageThatHoldsIt(): void
    {
        $this->setSiteConfig('OnlyTheseUsers', 'OnlyTheseUsers');
        $config = SiteConfig::current_site_config();
        $siteGroup = $this->createGroup('Site group');
        $config->ViewerGroups()->add($siteGroup);
        $config->EditorGroups()->add($siteGroup);
        $own = ['CanViewType' => 'OnlyTheseUsers', 'CanEditType' => 'OnlyTheseUsers'];
        $rule = $this->createPage('Rule', 0, Page::class, $own);
        $rule->ViewerGroups()->add($this->createGroup('Viewers'));
        $rule->EditorGroups()->add($this->createGroup('Writers'));
        $between = $this->createPage('Between', (int) $rule->ID, Page::class, PageTextsTest::INHERIT);
        $page = $this->createPage('Under', (int) $between->ID, Page::class, PageTextsTest::INHERIT);
        $descriptions = $this->readDescriptions($page);
        $this->assertSame(PageTextsTest::INHERITED . 'Only these groups: Viewers', $descriptions['CanViewType']);
        $this->assertSame(PageTextsTest::INHERITED . 'Only these groups: Writers', $descriptions['CanEditType']);
    }

    public function testGroupTitleWithMarkupShowsAsItIsStored(): void
    {
        $this->setSiteConfig('OnlyTheseUsers', 'LoggedInUsers');
        SiteConfig::current_site_config()->ViewerGroups()->add($this->createGroup('R&D <b>team</b>'));
        $page = $this->createPage('Under', 0, Page::class, PageTextsTest::INHERIT);
        $descriptions = $this->readDescriptions($page);
        $expected = PageTextsTest::INHERITED . 'Only these groups: R&D <b>team</b>';
        $this->assertSame($expected, $descriptions['CanViewType']);
    }

    public function testInheritedRuleByGroupsWithNoGroupsSaysNone(): void
    {
        $this->setSiteConfig('OnlyTheseUsers', 'LoggedInUsers');
        $page = $this->createPage('Under', 0, Page::class, PageTextsTest::INHERIT);
        $descriptions = $this->readDescriptions($page);
        $this->assertSame(PageTextsTest::INHERITED . 'Only these groups: none', $descriptions['CanViewType']);
    }

    public function testArchiveQuestionOfADraftWithNoChildrenHasNoUnpublishWarning(): void
    {
        $draft = $this->createPage('Draft');
        $withdrawn = $this->createPublishedPage('Withdrawn');
        $withdrawn->doUnpublish();
        $this->actAs('administrator');
        $this->assertSame(PageTextsTest::ARCHIVE_DRAFT, $this->readArchiveQuestion($draft));
        $this->assertSame(PageTextsTest::ARCHIVE_DRAFT, $this->readArchiveQuestion($withdrawn));
    }

    public function testArchiveQuestionKeepsItsWarningForPublishedPagesAndPagesWithChildren(): void
    {
        $published = $this->createPublishedPage('Published');
        $modified = $this->createPublishedPage('Modified');
        $modified->Title = 'Modified again';
        $modified->write();
        $draftParent = $this->createPage('Draft parent');
        $this->createPage('Child of draft', (int) $draftParent->ID);
        $publishedParent = $this->createPublishedPage('Published parent');
        $this->createPage('Child of published', (int) $publishedParent->ID);
        $home = $this->createPage('Home');
        $this->assertTrue($home->isHomePage());
        $this->actAs('administrator');
        $this->assertSame(PageTextsTest::ARCHIVE, $this->readArchiveQuestion($published));
        $this->assertSame(PageTextsTest::ARCHIVE, $this->readArchiveQuestion($modified));
        $this->assertSame(PageTextsTest::ARCHIVE_WITH_CHILDREN, $this->readArchiveQuestion($draftParent));
        $this->assertSame(PageTextsTest::ARCHIVE_WITH_CHILDREN, $this->readArchiveQuestion($publishedParent));
        $this->assertSame(PageTextsTest::HOME_WARNING, $this->readArchiveQuestion($home));
    }
}
