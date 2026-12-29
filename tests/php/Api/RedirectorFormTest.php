<?php

namespace SilverStripe\CMS\Tests\Api;

use Page;
use PHPUnit\Framework\Attributes\DataProvider;
use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\CMS\Model\RedirectorPage;
use SilverStripe\CMS\Model\SiteTree;

class RedirectorFormTest extends PageApiTestCase
{
    private const SHOW_WHEN = [
        'LinkToID' => ['field' => 'RedirectionType', 'values' => ['Internal']],
        'ExternalURL' => ['field' => 'RedirectionType', 'values' => ['External']],
        'LinkToFileID' => ['field' => 'RedirectionType', 'values' => ['File']],
    ];

    private function createRedirector(array $extra = []): SiteTree
    {
        return $this->createPage('Old address', 0, RedirectorPage::class, $extra);
    }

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

    private function namesWithDataKey(array $answer, string $key): array
    {
        $names = [];
        foreach ($this->walkFields($answer['schema']['fields']) as $field) {
            if (array_key_exists($key, $field['data'] ?? [])) {
                $names[] = $field['name'];
            }
        }
        sort($names);
        return $names;
    }

    /**
     * @return array{0: SiteTree, 1: SiteTree} A redirector page with two versions, and the target of the second
     */
    private function createRetargetedRedirector(): array
    {
        $first = $this->createPage('First target');
        $second = $this->createPage('Second target');
        $redirector = $this->createRedirector(['LinkToID' => $first->ID]);
        $redirector->LinkToID = $second->ID;
        $redirector->write();
        return [$redirector, $second];
    }

    public static function provideTargetFieldNamesItsChoice(): array
    {
        return [
            'page' => [
                'name' => 'LinkToID',
                'showWhen' => RedirectorFormTest::SHOW_WHEN['LinkToID'],
                'component' => 'ApiTreePicker',
                'list' => 'admin/api/cms/pages',
            ],
            'external address' => [
                'name' => 'ExternalURL',
                'showWhen' => RedirectorFormTest::SHOW_WHEN['ExternalURL'],
                'component' => null,
                'list' => null,
            ],
            'file' => [
                'name' => 'LinkToFileID',
                'showWhen' => RedirectorFormTest::SHOW_WHEN['LinkToFileID'],
                'component' => 'ApiUploadPicker',
                'list' => 'admin/api/assets/files',
            ],
        ];
    }

    #[DataProvider('provideTargetFieldNamesItsChoice')]
    public function testTargetFieldNamesItsChoice(
        string $name,
        array $showWhen,
        ?string $component,
        ?string $list
    ): void {
        $page = $this->createRedirector(['RedirectionType' => 'Internal']);
        $this->actAs('administrator');
        $fields = $this->schemaFields($this->readSchema($this->pageUrl($page, '/schema')));
        $this->assertArrayHasKey($name, $fields);
        $field = $fields[$name];
        $this->assertEquals($showWhen, $field['data']['showWhen'] ?? null);
        $this->assertArrayHasKey($field['data']['showWhen']['field'], $fields);
        $this->assertSame($component, $field['component']);
        if ($list === null) {
            $this->assertArrayNotHasKey('picker', $field['data']);
        } else {
            $this->assertStringEndsWith($list, $field['data']['picker']['list']);
        }
        $this->assertFalse($field['readOnly']);
    }

    public function testNoOtherFieldHasShowWhen(): void
    {
        $redirector = $this->createRedirector();
        $plain = $this->createPage('Plain');
        $this->actAs('administrator');
        $answer = $this->readSchema($this->pageUrl($redirector, '/schema'));
        $this->assertSame(['ExternalURL', 'LinkToFileID', 'LinkToID'], $this->namesWithDataKey($answer, 'showWhen'));
        $answer = $this->readSchema($this->pageUrl($plain, '/schema'));
        $this->assertSame([], $this->namesWithDataKey($answer, 'showWhen'));
    }

    public function testNewPageFormHasTheRulesAndStartsAsInternal(): void
    {
        $this->actAs('administrator');
        $query = '?context[class]=' . rawurlencode(RedirectorPage::class) . '&context[parent]=0';
        $answer = $this->readSchema(PageApiTestCase::ROOT . '/new/schema' . $query);
        $fields = $this->schemaFields($answer);
        foreach (RedirectorFormTest::SHOW_WHEN as $name => $showWhen) {
            $this->assertArrayHasKey($name, $fields);
            $this->assertEquals($showWhen, $fields[$name]['data']['showWhen'] ?? null);
        }
        $values = array_column($answer['state']['fields'], 'value', 'name');
        $this->assertSame('Internal', $values['RedirectionType']);
    }

    public function testReadOnlyFormKeepsShowWhen(): void
    {
        $this->setSiteConfig('Anyone', 'OnlyTheseUsers');
        $page = $this->createRedirector();
        $this->actAs('viewer');
        $fields = $this->schemaFields($this->readSchema($this->pageUrl($page, '/schema')));
        foreach (RedirectorFormTest::SHOW_WHEN as $name => $showWhen) {
            $this->assertArrayHasKey($name, $fields);
            $this->assertTrue($fields[$name]['readOnly']);
            $this->assertEquals($showWhen, $fields[$name]['data']['showWhen'] ?? null);
        }
        $this->assertArrayHasKey('RedirectionType', $fields);
        $this->assertTrue($fields['RedirectionType']['readOnly']);
    }

    public function testCompareToFormServesDiffsAndNoPicker(): void
    {
        [$page] = $this->createRetargetedRedirector();
        $this->actAs('administrator');
        $answer = $this->readSchema($this->pageUrl($page, '/versions/2?compareTo=1'));
        $fields = $this->schemaFields($answer);
        foreach (['LinkToID', 'LinkToFileID'] as $name) {
            $this->assertArrayHasKey($name, $fields);
            $this->assertSame('HtmlReadonlyField', $fields[$name]['component']);
            $this->assertArrayNotHasKey('picker', $fields[$name]['data'] ?? []);
            $this->assertTrue($fields[$name]['readOnly']);
        }
        $this->assertSame([], $this->namesWithDataKey($answer, 'picker'));
        $value = array_column($answer['state']['fields'], 'value', 'name')['LinkToID'];
        $this->assertIsArray($value);
        $this->assertSame(['html'], array_keys($value));
        $this->assertIsString($value['html']);
        $this->assertStringContainsString('<del', $value['html']);
        $this->assertStringContainsString('<ins', $value['html']);
    }

    public function testVersionFormKeepsItsPickers(): void
    {
        [$page, $target] = $this->createRetargetedRedirector();
        $this->actAs('administrator');
        $fields = $this->schemaFields($this->readSchema($this->pageUrl($page, '/versions/2')));
        $this->assertSame('ApiTreePicker', $fields['LinkToID']['component']);
        $picker = $fields['LinkToID']['data']['picker'];
        $this->assertSame('tree', $picker['kind']);
        $this->assertStringEndsWith('admin/api/cms/pages', $picker['list']);
        $this->assertSame([['ID' => (int) $target->ID, 'Title' => $target->Title]], $picker['selected']);
        $this->assertSame('ApiUploadPicker', $fields['LinkToFileID']['component']);
        $this->assertSame('upload', $fields['LinkToFileID']['data']['picker']['kind']);
        $this->assertStringEndsWith('admin/api/assets/files', $fields['LinkToFileID']['data']['picker']['list']);
    }

    public function testServerTakesTheTargetOfAChoiceThatIsNotCurrent(): void
    {
        $target = $this->createPage('Target', 0, Page::class);
        $page = $this->createRedirector(['RedirectionType' => 'Internal', 'LinkToID' => $target->ID]);
        $this->actAs('administrator');
        $response = $this->send('PATCH', $this->pageUrl($page), ['ExternalURL' => 'https://example.com/']);
        $this->assertStatus(200, $response);
        $answer = $this->decode($response);
        $this->assertSame('https://example.com/', $answer['ExternalURL']);
        $this->assertSame('Internal', $answer['RedirectionType']);
        $response = $this->send('PATCH', $this->pageUrl($page), ['RedirectionType' => 'External']);
        $this->assertStatus(200, $response);
        $answer = $this->decode($response);
        $this->assertSame('External', $answer['RedirectionType']);
        $this->assertSame((int) $target->ID, $answer['LinkToID']);
    }
}
