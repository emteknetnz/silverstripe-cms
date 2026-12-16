<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\JobWork;
use SilverStripe\Admin\Api\RecordWriter;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\ORM\DataList;
use SilverStripe\Security\Member;
use SilverStripe\Versioned\Versioned;

/**
 * Copies a page as a draft, with its draft subtree on request. The data holds id and withChildren, and the result
 * target is the address of the new top page.
 */
class DuplicateWork implements JobWork
{
    use Injectable;

    public function run(array $data, Member $member): array
    {
        $copy = Versioned::withVersionedMode(function () use ($data) {
            Versioned::set_stage(Versioned::DRAFT);
            return $this->copy(SiteTree::get()->byID($data['id']), (bool) $data['withChildren']);
        });
        return ['target' => ResourceRegistry::singleton()->findForClass(SiteTree::class)->getRecordLink($copy)];
    }

    /**
     * Runs in one transaction, so a failure part way copies nothing.
     */
    public function copy(SiteTree $page, bool $withChildren): SiteTree
    {
        return RecordWriter::create()->inTransaction(function () use ($page, $withChildren) {
            $copy = $page->duplicate();
            if ($withChildren) {
                $this->copyChildren($page, $copy);
            }
            return $copy;
        });
    }

    /**
     * Walks in Sort order, because Hierarchy::duplicateWithChildren() takes the database's order.
     */
    private function copyChildren(SiteTree $source, SiteTree $destination): void
    {
        /** @var DataList<SiteTree> $children */
        $children = $source->AllChildren();
        foreach ($children->sort(['Sort' => 'ASC', 'ID' => 'ASC']) as $child) {
            $childCopy = $child->duplicate();
            // duplicate() already wrote the copy among the original's siblings, so the parent, segment and position are set again
            $childCopy->ParentID = $destination->ID;
            $childCopy->URLSegment = $child->URLSegment;
            $childCopy->Sort = 0;
            $childCopy->write();
            $this->copyChildren($child, $childCopy);
        }
    }
}
