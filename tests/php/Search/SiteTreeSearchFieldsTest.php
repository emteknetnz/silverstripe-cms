<?php

namespace SilverStripe\CMS\Tests\Search;

use SilverStripe\CMS\Model\RedirectorPage;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Dev\SapphireTest;
use SilverStripe\Forms\DropdownField;

class SiteTreeSearchFieldsTest extends SapphireTest
{
    protected $usesDatabase = true;

    public function testTheSearchHasNoStatusFilterField(): void
    {
        $this->assertArrayNotHasKey('FilterClass', SiteTree::singleton()->searchableFields());
        $this->assertNull(SiteTree::singleton()->scaffoldSearchFields()->dataFieldByName('FilterClass'));
    }

    public function testThePageTypeSearchFieldKeepsItsTitles(): void
    {
        $field = SiteTree::singleton()->scaffoldSearchFields()->dataFieldByName('ClassName');
        $this->assertInstanceOf(DropdownField::class, $field);
        $this->assertSame('Any', $field->getEmptyString());
        $this->assertSame('Redirector Page', $field->getSource()[RedirectorPage::class]);
    }

    public function testTheDefaultSearchFindsWordsOfTheAddress(): void
    {
        $page = SiteTree::create(['Title' => 'Swimming', 'URLSegment' => 'lake-wanaka-adventure']);
        $page->write();
        SiteTree::create(['Title' => 'Other page'])->write();
        $results = SiteTree::singleton()->getDefaultSearchContext()->getQuery(['q' => 'lake wanaka']);
        $this->assertEquals([$page->ID], $results->column('ID'));
    }
}
