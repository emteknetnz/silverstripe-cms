<?php

namespace SilverStripe\CMS\Tests\Model;

use SilverStripe\CMS\Controllers\CMSMain;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Admin\LeftAndMain;
use SilverStripe\Core\Config\Config;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Security\InheritedPermissionFlusher;
use SilverStripe\Security\PermissionChecker;
use SilverStripe\Control\HTTPResponse_Exception;
use SilverStripe\Dev\FunctionalTest;
use SilverStripe\Security\Group;
use SilverStripe\Security\Member;
use SilverStripe\Security\Security;
use SilverStripe\SiteConfig\SiteConfig;
use SilverStripe\Subsites\Extensions\SiteTreeSubsites;
use SilverStripe\Versioned\Versioned;
use PHPUnit\Framework\Attributes\DataProvider;

class SiteTreePermissionsTest extends FunctionalTest
{
    protected static $fixture_file = "SiteTreePermissionsTest.yml";

    protected static $illegal_extensions = [
        SiteTree::class => [SiteTreeSubsites::class],
    ];

    protected function setUp(): void
    {
        parent::setUp();

        // we're testing HTTP status codes before being redirected to login forms
        $this->autoFollowRedirection = false;

        // Ensure all pages are published
        /** @var SiteTree $page */
        foreach (SiteTree::get() as $page) {
            if ($page->URLSegment !== 'draft-only') {
                $page->publishSingle();
            }
        }
    }


    public function testAccessingStageWithBlankStage()
    {
        $this->autoFollowRedirection = false;
        /** @var SiteTree $draftOnlyPage */
        $draftOnlyPage = $this->objFromFixture(SiteTree::class, 'draftOnlyPage');
        $this->logOut();
        $response = $this->get($draftOnlyPage->URLSegment . '?stage=Live');
        $this->assertEquals($response->getStatusCode(), '404');
        $response = $this->get($draftOnlyPage->URLSegment);
        $this->assertEquals($response->getStatusCode(), '404');
        // should be prompted for a login
        try {
            $response = $this->get($draftOnlyPage->URLSegment . '?stage=Stage');
        } catch (HTTPResponse_Exception $responseException) {
            $response = $responseException->getResponse();
        }
        $this->assertEquals($response->getStatusCode(), '302');
        $this->assertStringContainsString(
            Security::config()->get('login_url'),
            $response->getHeader('Location')
        );
        $this->logInWithPermission('ADMIN');
        $response = $this->get($draftOnlyPage->URLSegment . '?stage=Live');
        $this->assertEquals('404', $response->getStatusCode());
        $response = $this->get($draftOnlyPage->URLSegment . '?stage=Stage');
        $this->assertEquals('200', $response->getStatusCode());
        $draftOnlyPage->publishSingle();
        $response = $this->get($draftOnlyPage->URLSegment);
        $this->assertEquals('200', $response->getStatusCode());
    }

    public function testPermissionCheckingWorksOnDeletedPages()
    {
        // Set up fixture - a published page deleted from draft
        $this->logInWithPermission("ADMIN");
        $page = $this->objFromFixture(SiteTree::class, 'restrictedEditOnlySubadminGroup');
        $pageID = $page->ID;
        $this->assertTrue($page->publishRecursive());
        $page->delete();
        // Re-fetch the page from the live site
        $page = Versioned::get_one_by_stage(SiteTree::class, 'Live', "\"SiteTree\".\"ID\" = $pageID");
        // subadmin has edit rights on that page
        $member = $this->objFromFixture(Member::class, 'subadmin');
        Security::setCurrentUser($member);
        // Test can_edit_multiple
        $this->assertEquals(
            [ $pageID => true ],
            $page->getPermissionChecker()->canEditMultiple([$pageID], $member)
        );
        // Test canEdit
        Security::setCurrentUser($member);
        $this->assertTrue($page->canEdit());
    }

    public function testPermissionCheckingWorksOnUnpublishedPages()
    {
        // Set up fixture - an unpublished page
        $this->logInWithPermission("ADMIN");
        $page = $this->objFromFixture(SiteTree::class, 'restrictedEditOnlySubadminGroup');
        $pageID = $page->ID;
        $page->doUnpublish();
        // subadmin has edit rights on that page
        $member = $this->objFromFixture(Member::class, 'subadmin');
        Security::setCurrentUser($member);
        // Test can_edit_multiple
        $this->assertEquals(
            [ $pageID => true ],
            $page->getPermissionChecker()->canEditMultiple([$pageID], $member)
        );
        // Test canEdit
        Security::setCurrentUser($member);
        $this->assertTrue($page->canEdit());
    }

    public function testCanEditOnPageDeletedFromStageAndLiveReturnsFalse()
    {
        // Find a page that exists and delete it from both stage and published
        $this->logInWithPermission("ADMIN");
        $page = $this->objFromFixture(SiteTree::class, 'restrictedEditOnlySubadminGroup');
        $pageID = $page->ID;
        $page->doUnpublish();
        $page->delete();
        // We'll need to resurrect the page from the version cache to test this case
        $page = Versioned::get_latest_version(SiteTree::class, $pageID);
        // subadmin had edit rights on that page, but now it's gone
        $member = $this->objFromFixture(Member::class, 'subadmin');
        Security::setCurrentUser($member);
        $this->assertFalse($page->canEdit());
    }

    public function testCanViewStage()
    {
        // Get page & make sure it exists on Live
        /** @var SiteTree $page */
        $page = $this->objFromFixture(SiteTree::class, 'standardpage');
        $page->publishSingle();
        // Then make sure there's a new version on Stage
        $page->Title = '1';
        $page->write();
        $editor = $this->objFromFixture(Member::class, 'editor');
        $websiteuser = $this->objFromFixture(Member::class, 'websiteuser');
        $this->assertTrue($page->canViewStage('Live', $websiteuser));
        $this->assertFalse($page->canViewStage('Stage', $websiteuser));
        $this->assertTrue($page->canViewStage('Live', $editor));
        $this->assertTrue($page->canViewStage('Stage', $editor));
    }

    public function testAccessTabOnlyDisplaysWithGrantAccessPermissions()
    {
        $page = $this->objFromFixture(SiteTree::class, 'standardpage');
        $subadminuser = $this->objFromFixture(Member::class, 'subadmin');
        Security::setCurrentUser($subadminuser);
        $fields = $page->getSettingsFields();
        $this->assertFalse(
            $fields->dataFieldByName('CanViewType')->isReadonly()
        );
        $this->assertFalse(
            $fields->dataFieldByName('CanEditType')->isReadonly()
        );
        $editoruser = $this->objFromFixture(Member::class, 'editor');
        Security::setCurrentUser($editoruser);
        $fields = $page->getSettingsFields();
        $this->assertTrue(
            $fields->dataFieldByName('CanViewType')->isReadonly()
        );
        $this->assertTrue(
            $fields->dataFieldByName('CanEditType')->isReadonly()
        );
        $this->logOut();
    }

    public function testRestrictedViewLoggedInUsers()
    {
        $page = $this->objFromFixture(SiteTree::class, 'restrictedViewLoggedInUsers');
        // unauthenticated users
        $this->assertFalse(
            $page->canView(false)
        );
        $this->logOut();
        $response = $this->get($page->RelativeLink());
        $this->assertEquals(
            $response->getStatusCode(),
            302
        );
        // website users
        $websiteuser = $this->objFromFixture(Member::class, 'websiteuser');
        $this->assertTrue(
            $page->canView($websiteuser)
        );
        $this->logInAs($websiteuser);
        $response = $this->get($page->RelativeLink());
        $this->assertEquals(
            $response->getStatusCode(),
            200
        );
        $this->logOut();
    }

    public function testRestrictedViewOnlyTheseUsers()
    {
        $page = $this->objFromFixture(SiteTree::class, 'restrictedViewOnlyWebsiteUsers');
        // unauthenticcated users
        $this->assertFalse(
            $page->canView(false)
        );
        $this->logOut();
        $response = $this->get($page->RelativeLink());
        $this->assertEquals(
            $response->getStatusCode(),
            302
        );
        // subadmin users
        $subadminuser = $this->objFromFixture(Member::class, 'subadmin');
        $this->assertFalse(
            $page->canView($subadminuser)
        );
        $this->LogInAs($subadminuser);
        $response = $this->get($page->RelativeLink());
        $this->assertEquals(
            $response->getStatusCode(),
            403
        );
        $this->logOut();
        // website users
        $websiteuser = $this->objFromFixture(Member::class, 'websiteuser');
        $this->assertTrue(
            $page->canView($websiteuser)
        );
        $this->logInAs($websiteuser);
        $response = $this->get($page->RelativeLink());
        $this->assertEquals(
            $response->getStatusCode(),
            200
        );
        $this->logOut();
    }

    public function testRestrictedEditLoggedInUsers()
    {
        $page = $this->objFromFixture(SiteTree::class, 'restrictedEditLoggedInUsers');
        // unauthenticcated users
        $this->assertFalse(
            $page->canEdit(false)
        );
        // website users
        $websiteuser = $this->objFromFixture(Member::class, 'websiteuser');
        Security::setCurrentUser($websiteuser);
        $this->assertFalse(
            $page->canEdit($websiteuser)
        );
        // subadmin users
        $subadminuser = $this->objFromFixture(Member::class, 'subadmin');
        $this->assertTrue(
            $page->canEdit($subadminuser)
        );
    }

    public function testRestrictedEditOnlySubadminGroup()
    {
        $page = $this->objFromFixture(SiteTree::class, 'restrictedEditOnlySubadminGroup');
        // unauthenticated users
        $this->assertFalse(
            $page->canEdit(false)
        );
        // subadmin users
        $subadminuser = $this->objFromFixture(Member::class, 'subadmin');
        $this->assertTrue(
            $page->canEdit($subadminuser)
        );
        // website users
        $websiteuser = $this->objFromFixture(Member::class, 'websiteuser');
        $this->assertFalse(
            $page->canEdit($websiteuser)
        );
    }

    public function testRestrictedViewInheritance()
    {
        $parentPage = $this->objFromFixture(SiteTree::class, 'parent_restrictedViewOnlySubadminGroup');
        $childPage = $this->objFromFixture(SiteTree::class, 'child_restrictedViewOnlySubadminGroup');
        // unauthenticated users
        $this->assertFalse(
            $childPage->canView(false)
        );
        $this->logOut();
        $response = $this->get($childPage->RelativeLink());
        $this->assertEquals(
            $response->getStatusCode(),
            302
        );
        // subadmin users
        $subadminuser = $this->objFromFixture(Member::class, 'subadmin');
        $this->assertTrue(
            $childPage->canView($subadminuser)
        );
        $this->logInAs($subadminuser);
        $response = $this->get($childPage->RelativeLink());
        $this->assertEquals(
            $response->getStatusCode(),
            200
        );
        $this->logOut();
    }

    public function testRestrictedEditInheritance()
    {
        $parentPage = $this->objFromFixture(SiteTree::class, 'parent_restrictedEditOnlySubadminGroup');
        $childPage = $this->objFromFixture(SiteTree::class, 'child_restrictedEditOnlySubadminGroup');
        // unauthenticated users
        $this->assertFalse(
            $childPage->canEdit(false)
        );
        // subadmin users
        $subadminuser = $this->objFromFixture(Member::class, 'subadmin');
        $this->assertTrue(
            $childPage->canEdit($subadminuser)
        );
    }

    public function testDeleteRestrictedChild()
    {
        $parentPage = $this->objFromFixture(SiteTree::class, 'deleteTestParentPage');
        $childPage = $this->objFromFixture(SiteTree::class, 'deleteTestChildPage');
        // unauthenticated users
        $this->assertFalse(
            $parentPage->canDelete(false)
        );
        $this->assertFalse(
            $childPage->canDelete(false)
        );
    }

    public function testRestrictedEditLoggedInUsersDeletedFromStage()
    {
        $page = $this->objFromFixture(SiteTree::class, 'restrictedEditLoggedInUsers');
        $pageID = $page->ID;
        $this->logInWithPermission("ADMIN");
        $page->publishRecursive();
        $page->deleteFromStage('Stage');
        // Get the live version of the page
        $page = Versioned::get_one_by_stage(SiteTree::class, Versioned::LIVE, "\"SiteTree\".\"ID\" = $pageID");
        $this->assertTrue(is_object($page));
        // subadmin users
        $subadminuser = $this->objFromFixture(Member::class, 'subadmin');
        $this->assertTrue(
            $page->canEdit($subadminuser)
        );
    }

    public function testInheritCanViewFromSiteConfig()
    {
        $page = $this->objFromFixture(SiteTree::class, 'inheritWithNoParent');
        $siteconfig = $this->objFromFixture(SiteConfig::class, 'default');
        $editor = $this->objFromFixture(Member::class, 'editor');
        $editorGroup = $this->objFromFixture(Group::class, 'editorgroup');
        $siteconfig->CanViewType = 'Anyone';
        $siteconfig->write();
        $this->assertTrue(
            $page->canView(false)
        );
        $siteconfig->CanViewType = 'LoggedInUsers';
        $siteconfig->write();
        $this->assertFalse(
            $page->canView(false)
        );
        $siteconfig->CanViewType = 'LoggedInUsers';
        $siteconfig->write();
        $this->assertTrue(
            $page->canView($editor)
        );
        $siteconfig->CanViewType = 'OnlyTheseUsers';
        $siteconfig->ViewerGroups()->add($editorGroup);
        $siteconfig->write();
        $this->assertTrue(
            $page->canView($editor)
        );
        $this->assertFalse(
            $page->canView(false)
        );
    }

    public function testInheritCanEditFromSiteConfig()
    {
        $page = $this->objFromFixture(SiteTree::class, 'inheritWithNoParent');
        $siteconfig = $this->objFromFixture(SiteConfig::class, 'default');
        $editor = $this->objFromFixture(Member::class, 'editor');
        $user = $this->objFromFixture(Member::class, 'websiteuser');
        $editorGroup = $this->objFromFixture(Group::class, 'editorgroup');
        $siteconfig->CanEditType = 'LoggedInUsers';
        $siteconfig->write();
        $this->assertFalse(
            $page->canEdit(false)
        );
        Security::setCurrentUser($editor);
        $this->assertTrue(
            $page->canEdit()
        );
        $siteconfig->CanEditType = 'OnlyTheseUsers';
        $siteconfig->EditorGroups()->add($editorGroup);
        $siteconfig->write();
        $this->assertTrue(
            $page->canEdit($editor)
        );
        Security::setCurrentUser(null);
        $this->assertFalse(
            $page->canEdit(false)
        );
        Security::setCurrentUser($user);
        $this->assertFalse(
            $page->canEdit($user)
        );
    }

    public static function provideDuplicatePageWithGroupPermissions(): array
    {
        return [
            'Subadmin can view page duplicate.' => [
                'userName' => 'subadmin',
                'method' => 'canView',
                'expected' => true,
            ],
            'Subadmin can edit page duplicate.' => [
                'userName' => 'subadmin',
                'method' => 'canEdit',
                'expected' => true,
            ],
            'Editor can view page duplicate.' => [
                'userName' => 'editor',
                'method' => 'canView',
                'expected' => true,
            ],
            'Editor can edit page duplicate.' => [
                'userName' => 'editor',
                'method' => 'canEdit',
                'expected' => true,
            ],
            'User with "allsections" permission can view page duplicate.' => [
                'userName' => 'allsections',
                'method' => 'canView',
                'expected' => true,
            ],
            'User with "allsections" permission cannot edit page duplicate.' => [
                'userName' => 'allsections',
                'method' => 'canEdit',
                'expected' => false,
            ],
            'Websiteuser permission cannot view page duplicate.' => [
                'userName' => 'websiteuser',
                'method' => 'canView',
                'expected' => false,
            ],
            'Websiteuser permission cannot edit page duplicate.' => [
                'userName' => 'websiteuser',
                'method' => 'canEdit',
                'expected' => false,
            ],
        ];
    }

    /**
     * Test permissions on duplicate page
     */
    #[DataProvider('provideDuplicatePageWithGroupPermissions')]
    public function testDuplicatePageWithGroupPermissions(string $userName, string $method, bool $expected)
    {
        $originalPage = $this->objFromFixture(SiteTree::class, 'originalpage');
        $user = $this->objFromFixture(Member::class, $userName);
        $dupe = $originalPage->duplicate();
        $this->assertEquals($originalPage->Title, $dupe->Title);
        $this->assertEquals($dupe->CanViewType, 'OnlyTheseUsers');
        $this->assertEquals($dupe->CanEditType, 'OnlyTheseUsers');
        $this->assertSame($dupe->{$method}($user), $expected);
    }

    public function testInheritedPermissionFlusherServices(): void
    {
        $services = Injector::inst()->create(InheritedPermissionFlusher::class)->getServices();
        foreach ($services as $service) {
            $this->assertNotInstanceOf(CMSMain::class, $service);
        }
        $this->assertTrue(in_array(Injector::inst()->get(PermissionChecker::class . '.sitetree'), $services, true));
    }

    public function testCMSMainProvidesAccessPermission(): void
    {
        $permissions = CMSMain::singleton()->providePermissions();
        $this->assertSame(['CMS_ACCESS_CMSMain'], array_keys($permissions));
        $permission = $permissions['CMS_ACCESS_CMSMain'];
        $this->assertSame("Access to 'Pages' section", $permission['name']);
        $this->assertSame('CMS Access', $permission['category']);
        $this->assertSame(-99, $permission['sort']);
        $this->assertNotSame('', $permission['help']);
        $this->assertIsString($permission['help']);
        $this->assertSame('CMS_ACCESS_CMSMain', Config::inst()->get(CMSMain::class, 'required_permission_codes'));
        $this->assertSame('pages', Config::inst()->get(CMSMain::class, 'url_segment'));
        $this->assertTrue(is_subclass_of(CMSMain::class, LeftAndMain::class));
    }
}
