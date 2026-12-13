<?php

namespace SilverStripe\CMS\Tests\Controllers;

use PHPUnit\Framework\Attributes\DataProvider;
use ReflectionProperty;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\CMS\Tests\Controllers\PageTreeControllerTest\EmptyTreeTitlePage;
use SilverStripe\CMS\Tests\Controllers\PageTreeControllerTest\HiddenFromTreePage;
use SilverStripe\CMS\Tests\Controllers\PageTreeControllerTest\NoChildrenPage;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Config;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\Dev\FunctionalTest;
use SilverStripe\ORM\Hierarchy\Hierarchy;
use SilverStripe\SiteConfig\SiteConfig;
use SilverStripe\Versioned\Versioned;

class PageTreeControllerTest extends FunctionalTest
{
    protected static $fixture_file = 'PageTreeControllerTest.yml';

    protected static $extra_dataobjects = [
        NoChildrenPage::class,
        HiddenFromTreePage::class,
        EmptyTreeTitlePage::class,
    ];

    protected function setUp(): void
    {
        parent::setUp();

        // Hierarchy never clears its static caches of tree children, so these caches keep values from the fixtures of
        // earlier tests.
        foreach (['children_for_tree_ids_cache', 'children_for_tree_obj_cache'] as $property) {
            (new ReflectionProperty(Hierarchy::class, $property))->setValue(null, []);
        }
    }

    public function testCanViewWhenLoggedOut(): void
    {
        $this->logOut();
        $response = $this->ajaxGet('admin/pages/tree/children/0');
        $this->assertSame(403, $response->getStatusCode());
        $this->assertSame('1', $response->getHeader('X-Reauthenticate'));
    }

    public static function provideUrlSegmentLeavesTheOtherPagesRoutesAlone(): array
    {
        return [
            'pages section' => [
                'url' => 'admin/pages',
                'fixtureName' => null,
            ],
            'legacy tree' => [
                'url' => 'admin/pages/treeview',
                'fixtureName' => null,
            ],
            'edit form' => [
                'url' => 'admin/pages/edit/show/',
                'fixtureName' => 'parent',
            ],
        ];
    }

    #[DataProvider('provideUrlSegmentLeavesTheOtherPagesRoutesAlone')]
    public function testUrlSegmentLeavesTheOtherPagesRoutesAlone(string $url, ?string $fixtureName): void
    {
        $this->logInWithPermission('ADMIN');
        if ($fixtureName) {
            $url .= $this->idFromFixture(SiteTree::class, $fixtureName);
        }
        $response = $this->get($url);
        $this->assertSame(200, $response->getStatusCode());
        $this->assertStringStartsWith('text/html', $response->getHeader('Content-Type'));
    }

    private function ajaxGet(string $url): HTTPResponse
    {
        return $this->get($url, null, ['X-Requested-With' => 'XMLHttpRequest']);
    }

    private function decodeSuccess(HTTPResponse $response): array
    {
        if ($response->getStatusCode() !== 200) {
            $this->fail('Status ' . $response->getStatusCode() . ': ' . $response->getBody());
        }
        return json_decode($response->getBody(), true, 512, JSON_THROW_ON_ERROR);
    }
}
