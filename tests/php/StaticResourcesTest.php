<?php

namespace SilverStripe\CMS\Tests;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\CMS\Controllers\ContentController;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\Director;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Core\Kernel;
use SilverStripe\Core\Manifest\ModuleResource;
use SilverStripe\Core\Manifest\ModuleResourceLoader;
use SilverStripe\Core\Path;
use SilverStripe\Dev\SapphireTest;
use SilverStripe\Security\CMSSecurity;
use SilverStripe\View\Requirements;
use SilverStripe\View\Requirements_Backend;
use SilverStripe\Versioned\Versioned;

class StaticResourcesTest extends SapphireTest
{
    protected $usesDatabase = true;

    public static function provideKeptPageResourceExists(): array
    {
        return [
            'navigator stylesheet' => [
                'spec' => 'silverstripe/cms:client/static/styles/SilverStripeNavigator.css',
            ],
            'navigator script' => [
                'spec' => 'silverstripe/cms:client/static/js/SilverStripeNavigator.js',
            ],
            'embed fallback icon' => [
                'spec' => 'silverstripe/asset-admin:client/static/images/icon_file.png',
            ],
            'admin bundle stylesheet' => [
                'spec' => 'silverstripe/admin:client/static/styles/bundle.css',
            ],
        ];
    }

    #[DataProvider('provideKeptPageResourceExists')]
    public function testKeptPageResourceExists(string $spec): void
    {
        $resource = ModuleResourceLoader::singleton()->resolveResource($spec);
        $this->assertInstanceOf(ModuleResource::class, $resource);
        $this->assertTrue($resource->exists());
        $this->assertTrue(is_file($resource->getPath()));
    }

    public static function provideAdminBundleReferenceExists(): array
    {
        return [
            'eot font' => ['spec' => 'silverstripe/admin:client/static/fonts/silverstripe.eot'],
            'svg font' => ['spec' => 'silverstripe/admin:client/static/fonts/silverstripe.svg'],
            'ttf font' => ['spec' => 'silverstripe/admin:client/static/fonts/silverstripe.ttf'],
            'woff font' => ['spec' => 'silverstripe/admin:client/static/fonts/silverstripe.woff'],
            'content header image' => ['spec' => 'silverstripe/admin:client/static/images/cms_content_header.png'],
            'site tree icons image' => ['spec' => 'silverstripe/admin:client/static/images/sitetree_ss_default_icons.png'],
            'site tree icons 2x image' => [
                'spec' => 'silverstripe/admin:client/static/images/sitetree_ss_default_icons@2x.png',
            ],
            'sprite image' => ['spec' => 'silverstripe/admin:client/static/images/sprite-sprites-32x32.png'],
        ];
    }

    #[DataProvider('provideAdminBundleReferenceExists')]
    public function testAdminBundleReferenceExists(string $spec): void
    {
        $resource = ModuleResourceLoader::singleton()->resolveResource($spec);
        $this->assertInstanceOf(ModuleResource::class, $resource);
        $this->assertTrue($resource->exists());
        $this->assertTrue(is_file($resource->getPath()));
    }

    public static function provideKeptPageResourceIsServedFromPublicFolder(): array
    {
        return [
            'navigator stylesheet' => [
                'spec' => 'silverstripe/cms:client/static/styles/SilverStripeNavigator.css',
            ],
            'navigator script' => [
                'spec' => 'silverstripe/cms:client/static/js/SilverStripeNavigator.js',
            ],
            'embed fallback icon' => [
                'spec' => 'silverstripe/asset-admin:client/static/images/icon_file.png',
            ],
            'admin bundle stylesheet' => [
                'spec' => 'silverstripe/admin:client/static/styles/bundle.css',
            ],
        ];
    }

    #[DataProvider('provideKeptPageResourceIsServedFromPublicFolder')]
    public function testKeptPageResourceIsServedFromPublicFolder(string $spec): void
    {
        $url = ModuleResourceLoader::resourceURL($spec);
        $path = (string) parse_url($url, PHP_URL_PATH);
        $baseURL = Director::baseURL();
        if (str_starts_with($path, $baseURL)) {
            $path = substr($path, strlen($baseURL));
        }
        $this->assertStringStartsWith('_resources/vendor/silverstripe/', $path);
        $this->assertStringContainsString('/client/static/', $path);
        $this->assertTrue(is_file(Path::join(Director::publicFolder(), $path)));
    }

    public function testNavigatorLoadsStaticFilesForAdmin(): void
    {
        $page = SiteTree::create(['Title' => 'Home', 'URLSegment' => 'home']);
        $page->write();
        $this->logInWithPermission('ADMIN');
        Requirements::set_backend(Requirements_Backend::create());
        ContentController::create($page)->SilverStripeNavigator();
        $css = array_keys(Requirements::backend()->getCSS());
        $js = array_keys(Requirements::backend()->getJavascript());
        $this->assertContains('vendor/silverstripe/cms/client/static/styles/SilverStripeNavigator.css', $css);
        $this->assertContains('vendor/silverstripe/cms/client/static/js/SilverStripeNavigator.js', $js);
        foreach (array_merge($css, $js) as $key) {
            $this->assertStringNotContainsString('client/dist', $key);
        }
    }

    public function testArchivedMessageLoadsStaticStylesheetOnLiveSite(): void
    {
        $page = SiteTree::create(['Title' => 'Home', 'URLSegment' => 'home']);
        $page->write();
        $this->logOut();
        Requirements::set_backend(Requirements_Backend::create());
        $kernel = Injector::inst()->get(Kernel::class);
        $oldEnvironment = $kernel->getEnvironment();
        $oldReadingMode = Versioned::get_reading_mode();
        try {
            $kernel->setEnvironment(Kernel::LIVE);
            Versioned::set_reading_mode('Archive.2020-01-01 00:00:00');
            $html = ContentController::create($page)->SilverStripeNavigator();
        } finally {
            $kernel->setEnvironment($oldEnvironment);
            Versioned::set_reading_mode($oldReadingMode);
        }
        $css = array_keys(Requirements::backend()->getCSS());
        $this->assertStringContainsString('id="SilverStripeNavigatorMessage"', (string) $html);
        $this->assertContains('vendor/silverstripe/cms/client/static/styles/SilverStripeNavigator.css', $css);
        foreach ($css as $key) {
            $this->assertStringNotContainsString('client/dist', $key);
        }
    }

    public function testCmsSecurityDoesNotLoadVendorScript(): void
    {
        Requirements::set_backend(Requirements_Backend::create());
        CMSSecurity::create()->doInit();
        foreach (array_keys(Requirements::backend()->getJavascript()) as $key) {
            $this->assertStringEndsNotWith('client/dist/js/vendor.js', $key);
        }
        $this->assertContains(
            'vendor/silverstripe/admin/client/dist/styles/bundle.css',
            array_keys(Requirements::backend()->getCSS())
        );
    }

    public static function provideBuiltDistKeepsStaticResource(): array
    {
        return [
            'bundle stylesheet' => ['spec' => 'silverstripe/admin:client/dist/styles/bundle.css'],
            'font' => ['spec' => 'silverstripe/admin:client/dist/fonts/silverstripe.woff'],
            'image' => ['spec' => 'silverstripe/admin:client/dist/images/sprite-sprites-32x32.png'],
        ];
    }

    #[DataProvider('provideBuiltDistKeepsStaticResource')]
    public function testBuiltDistKeepsStaticResource(string $spec): void
    {
        $resource = ModuleResourceLoader::singleton()->resolveResource($spec);
        $this->assertInstanceOf(ModuleResource::class, $resource);
        $this->assertTrue($resource->exists());
    }
}
