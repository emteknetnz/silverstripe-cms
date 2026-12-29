<?php

namespace SilverStripe\CMS\Tests\Api;

use Page;
use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\CMS\Model\RedirectorPage;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\Director;
use SilverStripe\Core\Config\Config;
use SilverStripe\View\Parsers\URLSegmentFilter;

class UrlSegmentFieldTest extends PageApiTestCase
{
    private const FILE = 'client/dist/esm/fields/SiteTreeURLSegmentField.js';

    private const SPECIAL = 'Special characters are automatically converted or removed.';

    private function readSchema(string $url): array
    {
        $response = $this->send('GET', $url, null, 'form-schema');
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    private function walkFields(array $fields): array
    {
        $all = [];
        foreach ($fields as $field) {
            $all[] = $field;
            $all = array_merge($all, $this->walkFields($field['children'] ?? []));
        }
        return $all;
    }

    private function schemaFields(array $answer): array
    {
        return array_column($this->walkFields($answer['schema']['fields']), null, 'name');
    }

    private function segmentFieldOf(SiteTree $page): array
    {
        return $this->schemaFields($this->readSchema($this->pageUrl($page, '/schema')))['URLSegment'];
    }

    private function baseUrl(): string
    {
        return rtrim(Director::absoluteBaseURL(), '/') . '/';
    }

    private function segmentData(string $prefix, bool $isPublished = false, bool $isHomePage = false): array
    {
        return [
            'prefix' => $prefix,
            'suffix' => '?stage=Stage',
            'defaultUrl' => 'new-page',
            'isPublished' => $isPublished,
            'isHomePage' => $isHomePage,
        ];
    }

    private function helperData(int $parent, ?int $id = null): array
    {
        $helper = [
            'kind' => 'url-segment',
            'resource' => 'cms/pages',
            'operation' => 'suggest-url-segment',
            'parent' => $parent,
        ];
        return $id === null ? $helper : $helper + ['id' => $id];
    }

    private function assertSameKeys(array $expected, array $actual): void
    {
        ksort($expected);
        ksort($actual);
        $this->assertSame($expected, $actual);
    }

    public static function provideDataOfAPage(): array
    {
        return [
            'root page' => [
                'isChild' => false,
                'path' => '',
            ],
            'child page' => [
                'isChild' => true,
                'path' => 'parent/',
            ],
        ];
    }

    #[DataProvider('provideDataOfAPage')]
    public function testDataOfAPage(bool $isChild, string $path): void
    {
        $parent = $this->createPage('Parent');
        $parentID = $isChild ? (int) $parent->ID : 0;
        $page = $this->createPage('About us', $parentID);
        $this->actAs('administrator');
        $field = $this->segmentFieldOf($page);
        $this->assertSameKeys($this->helperData($parentID, (int) $page->ID), $field['data']['helper'] ?? []);
        $this->assertSameKeys($this->segmentData($this->baseUrl() . $path), $field['data']['segment'] ?? []);
        $this->assertStringContainsString(UrlSegmentFieldTest::FILE, $field['componentFile'] ?? '');
        $this->assertFalse($field['readOnly']);
    }

    public function testDataOfTheHomePage(): void
    {
        $page = $this->createPublishedPage('Home');
        $this->assertTrue($page->isHomePage());
        $this->actAs('administrator');
        $field = $this->segmentFieldOf($page);
        $expected = $this->segmentData($this->baseUrl(), true, true);
        $this->assertSameKeys($expected, $field['data']['segment'] ?? []);
    }

    public function testDataOfANewPage(): void
    {
        $this->actAs('administrator');
        $query = '?context[class]=' . rawurlencode(Page::class) . '&context[parent]=0';
        $answer = $this->readSchema(PageApiTestCase::ROOT . '/new/schema' . $query);
        $field = $this->schemaFields($answer)['URLSegment'];
        $this->assertSameKeys($this->helperData(0), $field['data']['helper'] ?? []);
        $this->assertSameKeys($this->segmentData($this->baseUrl()), $field['data']['segment'] ?? []);
    }

    public static function provideIsPublishedFollowsTheLiveVersion(): array
    {
        return [
            'draft' => [
                'state' => 'draft',
                'isPublished' => false,
            ],
            'published' => [
                'state' => 'published',
                'isPublished' => true,
            ],
            'modified' => [
                'state' => 'modified',
                'isPublished' => true,
            ],
            'unpublished' => [
                'state' => 'unpublished',
                'isPublished' => false,
            ],
        ];
    }

    #[DataProvider('provideIsPublishedFollowsTheLiveVersion')]
    public function testIsPublishedFollowsTheLiveVersion(string $state, bool $isPublished): void
    {
        $page = $state === 'draft' ? $this->createPage('About us') : $this->createPublishedPage('About us');
        if ($state === 'modified') {
            $page->Content = '<p>New words</p>';
            $page->write();
        }
        if ($state === 'unpublished') {
            $page->doUnpublish();
        }
        $this->actAs('administrator');
        $field = $this->segmentFieldOf($page);
        $this->assertSame($isPublished, $field['data']['segment']['isPublished'] ?? null);
    }

    public function testRedirectorPageKeepsItsOwnRules(): void
    {
        $page = $this->createPage('Old address', 0, RedirectorPage::class);
        $this->actAs('administrator');
        $fields = $this->schemaFields($this->readSchema($this->pageUrl($page, '/schema')));
        $data = $fields['URLSegment']['data'];
        $this->assertSame('new-redirector-page', $data['segment']['defaultUrl'] ?? null);
        $this->assertSame('url-segment', $data['helper']['kind'] ?? null);
        $showWhen = ['field' => 'RedirectionType', 'values' => ['External']];
        $this->assertEquals($showWhen, $fields['ExternalURL']['data']['showWhen'] ?? null);
    }

    public static function provideHelpTextIsTheDescription(): array
    {
        return [
            'page with no children' => [
                'hasChild' => false,
                'allowsMultibyte' => false,
                'expected' => UrlSegmentFieldTest::SPECIAL,
            ],
            'page with a child' => [
                'hasChild' => true,
                'allowsMultibyte' => false,
                'expected' => "Changing this page's link will also affect the links of all child pages. "
                    . UrlSegmentFieldTest::SPECIAL,
            ],
            'multibyte segments and no children' => [
                'hasChild' => false,
                'allowsMultibyte' => true,
                'expected' => null,
            ],
        ];
    }

    #[DataProvider('provideHelpTextIsTheDescription')]
    public function testHelpTextIsTheDescription(bool $hasChild, bool $allowsMultibyte, ?string $expected): void
    {
        Config::modify()->set(URLSegmentFilter::class, 'default_allow_multibyte', $allowsMultibyte);
        $page = $this->createPage('About us');
        if ($hasChild) {
            $this->createPage('Child', (int) $page->ID);
        }
        $this->actAs('administrator');
        $this->assertSame($expected, $this->segmentFieldOf($page)['description']);
    }

    public function testReadOnlyFormKeepsWhatTheLinkNeeds(): void
    {
        $this->setSiteConfig('Anyone', 'OnlyTheseUsers');
        $page = $this->createPublishedPage('About us');
        $this->actAs('viewer');
        $field = $this->segmentFieldOf($page);
        $this->assertTrue($field['readOnly']);
        $this->assertStringContainsString(UrlSegmentFieldTest::FILE, $field['componentFile'] ?? '');
        $expected = $this->segmentData($this->baseUrl(), true);
        $this->assertSameKeys($expected, $field['data']['segment'] ?? []);
    }
}
