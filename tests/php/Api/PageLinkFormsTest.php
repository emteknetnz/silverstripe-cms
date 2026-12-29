<?php

namespace SilverStripe\CMS\Tests\Api;

use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\Control\HTTPResponse;
use stdClass;

class PageLinkFormsTest extends PageApiTestCase
{
    protected $usesDatabase = true;

    private const BASE = 'admin/api/admin/forms/';

    private const FORMS = ['editor-internal-link', 'editor-anchor-link'];

    private function queryOf(array $context): string
    {
        return $context ? '?' . http_build_query(['context' => $context]) : '';
    }

    private function validate(string $name, array|object $body, array $context = []): HTTPResponse
    {
        $url = PageLinkFormsTest::BASE . $name . ':validate' . $this->queryOf($context);
        return $this->send('POST', $url, $body, 'form-values');
    }

    private function schemaOf(string $name, array $context = []): array
    {
        $url = PageLinkFormsTest::BASE . $name . '/schema' . $this->queryOf($context);
        $response = $this->send('GET', $url, null, 'form-schema');
        $this->assertStatus(200, $response);
        return $this->decode($response);
    }

    public static function provideAPageFormRequiresItsPage(): array
    {
        $bodies = [
            'no key' => new stdClass(),
            'empty' => ['PageID' => ''],
            'null' => ['PageID' => null],
            'zero' => ['PageID' => 0],
            'zero string' => ['PageID' => '0'],
        ];
        $rows = [];
        foreach (PageLinkFormsTest::FORMS as $name) {
            foreach ($bodies as $case => $body) {
                $rows["$name with $case"] = [
                    'name' => $name,
                    'body' => $body,
                ];
            }
        }
        return $rows;
    }

    #[DataProvider('provideAPageFormRequiresItsPage')]
    public function testAPageFormRequiresItsPage(string $name, array|object $body): void
    {
        $this->actAs('editor');
        $this->assertSingleError(422, 'validation_failed', $this->validate($name, $body), 'PageID');
    }

    public static function provideAPageFormAcceptsAPageAndStillRequiresText(): array
    {
        $rows = [];
        foreach (PageLinkFormsTest::FORMS as $name) {
            $rows[$name] = ['name' => $name];
        }
        return $rows;
    }

    #[DataProvider('provideAPageFormAcceptsAPageAndStillRequiresText')]
    public function testAPageFormAcceptsAPageAndStillRequiresText(string $name): void
    {
        $page = $this->createPage('Target');
        $this->actAs('editor');
        $context = ['requireLinkText' => 1];
        $response = $this->validate($name, ['PageID' => $page->ID]);
        $this->assertStatus(200, $response);
        $this->assertSame($page->ID, (int) $this->decode($response)['values']['PageID']);
        $this->assertSingleError(422, 'validation_failed', $this->validate($name, ['PageID' => $page->ID], $context), 'Text');
        $response = $this->validate($name, ['PageID' => $page->ID, 'Text' => 'Read more'], $context);
        $this->assertStatus(200, $response);
        $this->assertSame($page->ID, (int) $this->decode($response)['values']['PageID']);
        $this->assertSame('Read more', $this->decode($response)['values']['Text']);
        $this->assertSingleError(422, 'validation_failed', $this->validate($name, ['PageID' => 0, 'Text' => 'Read more'], $context), 'PageID');
    }

    public static function provideItemIDPreselectsThePageInAPageForm(): array
    {
        return PageLinkFormsTest::provideAPageFormAcceptsAPageAndStillRequiresText();
    }

    #[DataProvider('provideItemIDPreselectsThePageInAPageForm')]
    public function testItemIDPreselectsThePageInAPageForm(string $name): void
    {
        $page = $this->createPage('Linked page');
        $this->actAs('editor');
        $cases = [
            [['itemID' => $page->ID], $page->ID, [['ID' => $page->ID, 'Title' => 'Linked page']]],
            [[], 0, []],
            [['itemID' => 0], 0, []],
        ];
        foreach ($cases as [$context, $value, $selected]) {
            $schema = $this->schemaOf($name, $context);
            $states = array_column($schema['state']['fields'], null, 'name');
            $fields = array_column($schema['schema']['fields'], null, 'name');
            $this->assertSame($value, (int) $states['PageID']['value']);
            $this->assertSame($selected, $fields['PageID']['data']['picker']['selected']);
        }
    }

    public static function provideAnEmptiedPageFieldIsRefusedAlthoughItemIDNamesAPage(): array
    {
        return PageLinkFormsTest::provideAPageFormAcceptsAPageAndStillRequiresText();
    }

    #[DataProvider('provideAnEmptiedPageFieldIsRefusedAlthoughItemIDNamesAPage')]
    public function testAnEmptiedPageFieldIsRefusedAlthoughItemIDNamesAPage(string $name): void
    {
        $page = $this->createPage('Linked page');
        $this->actAs('editor');
        $context = ['itemID' => $page->ID];
        $this->assertSingleError(422, 'validation_failed', $this->validate($name, ['PageID' => 0], $context), 'PageID');
        $this->assertSingleError(422, 'validation_failed', $this->validate($name, ['PageID' => ''], $context), 'PageID');
    }
}
