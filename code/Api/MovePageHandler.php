<?php

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\ServedFormFactory;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\Controller;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\ORM\DataObject;
use SilverStripe\ORM\DB;
use SilverStripe\Security\Member;
use SilverStripe\SiteConfig\SiteConfig;

/**
 * Action move: gives the page a new parent and position, writing the draft only. Sort renumbers the new siblings; After shifts them in one set-based update.
 */
class MovePageHandler
{
    use Injectable;

    private const AFTER_MESSAGE = 'After must be 0 or the ID of another page that is a child of the new parent.';

    private const KEYS = ['ParentID', 'Sort', 'After'];

    public function handle(ApiContext $context, array $data): void
    {
        foreach (array_keys($data) as $key) {
            if (!in_array($key, MovePageHandler::KEYS, true)) {
                throw new ApiException(422, 'field_not_writable', 'Only ParentID, Sort and After can be sent.', (string) $key);
            }
        }
        $parentID = $data['ParentID'] ?? null;
        if (!is_int($parentID) || $parentID < 0) {
            throw new ApiException(422, 'validation_failed', 'The parent must be a page ID, or 0 for the root.', 'ParentID');
        }
        $position = $data['Sort'] ?? null;
        if (array_key_exists('Sort', $data) && (!is_int($position) || $position < 1)) {
            throw new ApiException(422, 'validation_failed', 'The position must be a whole number from 1.', 'Sort');
        }
        $after = $data['After'] ?? null;
        if (array_key_exists('After', $data)) {
            if (array_key_exists('Sort', $data)) {
                throw new ApiException(422, 'validation_failed', 'Send either Sort or After, not both.', 'After');
            }
            if (!is_int($after) || $after < 0) {
                throw new ApiException(422, 'validation_failed', MovePageHandler::AFTER_MESSAGE, 'After');
            }
        }
        $member = $context->getMember();
        $page = $context->getRecord();
        $this->assertFormOffersParentID($context);
        $parent = $parentID ? $this->findParent($context, $parentID) : null;
        $this->assertValidParent($page, $parent);
        if ($parent && !$parent->canAddChildren($member)) {
            throw new ApiException(403, 'forbidden', 'You cannot add pages below this parent.', 'ParentID');
        }
        $changesRoot = !$parentID !== !$page->ParentID;
        if ($changesRoot && !SiteConfig::current_site_config()->canCreateTopLevel($member)) {
            throw new ApiException(403, 'forbidden', 'You cannot add or remove pages at the top level.', 'ParentID');
        }
        $afterSort = array_key_exists('After', $data) ? $this->findAfterSort($page, $parentID, $after, $member) : null;
        $page->ParentID = $parentID;
        $page->write();
        if ($afterSort !== null) {
            $this->placeAfter($page, $afterSort);
        } else {
            $this->renumberSiblings($page, $position);
        }
    }

    /**
     * Returns the Sort to place the page after: that of the sibling, or 0 for first (a Sort below 1 would be replaced by SiteTree::onBeforeWrite() on the next save). A sibling that is missing,
     * hidden, not a child of the new parent or the page itself give the same answer.
     */
    private function findAfterSort(SiteTree $page, int $parentID, int $after, Member $member): int
    {
        if ($after === 0) {
            return 0;
        }
        $sibling = (string) $after === (string) $page->ID ? null : SiteTree::get()->filter(['ID' => $after, 'ParentID' => $parentID])->first();
        if (!$sibling || !$sibling->canView($member)) {
            throw new ApiException(422, 'validation_failed', MovePageHandler::AFTER_MESSAGE, 'After');
        }
        return (int) $sibling->Sort;
    }

    /**
     * Shifts every sibling below the anchor up by one and puts the page in the gap: two writes whatever the sibling count.
     */
    private function placeAfter(SiteTree $page, int $afterSort): void
    {
        $table = DataObject::getSchema()->tableName(SiteTree::class);
        DB::prepared_query(
            "UPDATE \"$table\" SET \"Sort\" = \"Sort\" + 1 WHERE \"ParentID\" = ? AND \"Sort\" > ? AND \"ID\" <> ?",
            [$page->ParentID, $afterSort, $page->ID]
        );
        DB::prepared_query("UPDATE \"$table\" SET \"Sort\" = ? WHERE \"ID\" = ?", [$afterSort + 1, $page->ID]);
    }

    /**
     * Without SITETREE_REORGANISE no form of the page offers a writable ParentID.
     */
    private function assertFormOffersParentID(ApiContext $context): void
    {
        $entry = $context->getEntry();
        foreach (array_merge([''], array_keys($entry->getVariants())) as $variant) {
            $variantContext = ApiContext::create($context->getMember(), $entry, $context->getRecord(), $variant, false);
            $field = ServedFormFactory::singleton()->createForm($variantContext, Controller::curr())->Fields()->dataFieldByName('ParentID');
            if ($field && !$field->isReadonly() && !$field->isDisabled()) {
                return;
            }
        }
        throw new ApiException(403, 'forbidden', 'You cannot move pages.', 'ParentID');
    }

    /**
     * A parent that is missing and one that the user cannot view give the same answer.
     */
    private function findParent(ApiContext $context, int $parentID): SiteTree
    {
        $parent = SiteTree::get()->byID($parentID);
        if (!$parent || !$parent->canView($context->getMember())) {
            throw new ApiException(422, 'validation_failed', 'The parent page does not exist.', 'ParentID');
        }
        return $parent;
    }

    private function assertValidParent(SiteTree $page, ?SiteTree $parent): void
    {
        if (!$parent) {
            if (!$page->config()->get('can_be_root')) {
                throw new ApiException(422, 'invalid_parent', 'This page type cannot be at the top level.');
            }
            return;
        }
        for ($ancestor = $parent; $ancestor; $ancestor = $ancestor->ParentID ? SiteTree::get()->byID($ancestor->ParentID) : null) {
            if ((string) $ancestor->ID === (string) $page->ID) {
                throw new ApiException(422, 'invalid_parent', 'A page cannot be moved below itself.');
            }
        }
        if (!in_array($page->ClassName, $parent->allowedChildren(), true)) {
            throw new ApiException(422, 'invalid_parent', 'The parent does not allow this page type.');
        }
    }

    /**
     * Puts the page at the 1-based position (last without one) and numbers its siblings 1 to n in the draft table.
     * It uses SQL because a write of each sibling would add a version.
     */
    private function renumberSiblings(SiteTree $page, ?int $position): void
    {
        $ids = SiteTree::get()
            ->filter('ParentID', $page->ParentID)
            ->exclude('ID', $page->ID)
            ->sort(['Sort' => 'ASC', 'ID' => 'ASC'])
            ->column('ID');
        array_splice($ids, $position ? $position - 1 : count($ids), 0, [$page->ID]);
        $table = DataObject::getSchema()->tableName(SiteTree::class);
        foreach ($ids as $index => $id) {
            DB::prepared_query("UPDATE \"$table\" SET \"Sort\" = ? WHERE \"ID\" = ?", [$index + 1, $id]);
        }
    }
}
