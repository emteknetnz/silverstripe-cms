<?php

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\JobWork;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\ORM\DB;
use SilverStripe\Security\Member;
use Throwable;

/**
 * Copies a page, with its draft subtree on request. The data holds id and withChildren. The result target is the new top page.
 */
class DuplicateWork implements JobWork
{
    use Injectable;

    public function run(array $data, Member $member): array
    {
        $page = SiteTree::get()->byID($data['id']);
        $copy = $this->copy($page, (bool) $data['withChildren']);
        return ['target' => ResourceRegistry::singleton()->findByAddress('cms', 'pages')->getRecordLink($copy)];
    }

    /**
     * Runs in one transaction, so a failure part way copies nothing.
     */
    public function copy(SiteTree $page, bool $withChildren): SiteTree
    {
        $conn = DB::get_conn();
        $conn->transactionStart();
        try {
            $copy = $page->duplicate();
            if ($withChildren) {
                $this->copyChildren($page, $copy);
            }
            $conn->transactionEnd();
        } catch (Throwable $e) {
            $conn->transactionRollback();
            throw $e;
        }
        return $copy;
    }

    /**
     * Walks in Sort order, because Hierarchy::duplicateWithChildren() takes the database's order.
     */
    private function copyChildren(SiteTree $source, SiteTree $destination): void
    {
        foreach ($source->AllChildren()->sort(['Sort' => 'ASC', 'ID' => 'ASC']) as $child) {
            $childCopy = $child->duplicate();
            // The first write already put the copy among the original's siblings, so the segment and position are reset for the new parent
            $childCopy->ParentID = $destination->ID;
            $childCopy->URLSegment = $child->URLSegment;
            $childCopy->Sort = 0;
            $childCopy->write();
            $this->copyChildren($child, $childCopy);
        }
    }
}
