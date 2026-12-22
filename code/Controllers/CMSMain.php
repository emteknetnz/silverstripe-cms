<?php

namespace SilverStripe\CMS\Controllers;

use SilverStripe\Admin\AdminRootController;
use SilverStripe\Admin\LeftAndMain;
use SilverStripe\ORM\DataObject;
use SilverStripe\Security\PermissionProvider;

/**
 * The "Pages" section of the CMS. The React shell and the API do the work, so this class carries the
 * section's configuration and its permission code.
 */
class CMSMain extends LeftAndMain implements PermissionProvider
{
    private static string $url_segment = 'pages';

    private static $menu_title = 'Pages';

    private static string $menu_icon_class = 'font-icon-sitemap';

    private static int $menu_priority = 10;

    private static string|array $required_permission_codes = 'CMS_ACCESS_CMSMain';

    /**
     * Get the link for editing a record: the shell's page URL.
     *
     * @see CMSEditLinkExtension::getCMSEditLinkForManagedDataObject()
     */
    public function getCMSEditLinkForManagedDataObject(DataObject $obj): string
    {
        return AdminRootController::admin_url("pages/edit/{$obj->ID}");
    }

    public function providePermissions()
    {
        $title = CMSMain::menu_title();
        return [
            "CMS_ACCESS_CMSMain" => [
                'name' => _t(LeftAndMain::class . '.ACCESS', "Access to '{title}' section", ['title' => $title]),
                'category' => _t(LeftAndMain::class . '.CMS_ACCESS_CATEGORY', 'CMS Access'),
                'help' => _t(
                    __CLASS__ . '.ACCESS_HELP',
                    'Allow viewing of the section containing page tree and content. View and edit permissions can be handled through page specific dropdowns, as well as the separate "Content permissions".'
                ),
                'sort' => -99 // below "CMS_ACCESS_LeftAndMain", but above everything else
            ]
        ];
    }
}
