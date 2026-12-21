<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Operations\RecordOperationHandler;
use SilverStripe\Admin\Api\Records\RecordRepresenter;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\ORM\DataObject;
use SilverStripe\ORM\DB;
use SilverStripe\Security\Member;
use SilverStripe\SiteConfig\SiteConfig;

/**
 * The move operation: gives the page a new parent and position, writing the draft only. Sort renumbers the new
 * siblings, and After shifts them in one set-based update.
 */
class MovePageHandler implements RecordOperationHandler
{
    use Injectable;

    private const KEYS = ['ParentID', 'Sort', 'After'];

    public function handle(ApiContext $context, array $data): array
    {
        foreach (array_keys($data) as $key) {
            if (!in_array($key, MovePageHandler::KEYS, true)) {
                throw new ApiException(422, 'field_not_writable', _t(__CLASS__ . '.KEY', 'Only ParentID, Sort and After can be sent.'), (string) $key);
            }
        }
        $parentID = $data['ParentID'] ?? null;
        if (!is_int($parentID) || $parentID < 0) {
            throw new ApiException(422, 'validation_failed', _t(__CLASS__ . '.PARENT_ID', 'The parent must be a page ID, or 0 for the root.'), 'ParentID');
        }
        $position = $data['Sort'] ?? null;
        if (array_key_exists('Sort', $data) && (!is_int($position) || $position < 1)) {
            throw new ApiException(422, 'validation_failed', _t(__CLASS__ . '.SORT', 'The position must be a whole number from 1.'), 'Sort');
        }
        $after = $data['After'] ?? null;
        if (array_key_exists('After', $data)) {
            if (array_key_exists('Sort', $data)) {
                throw new ApiException(422, 'validation_failed', _t(__CLASS__ . '.AFTER_WITH_SORT', 'Send either Sort or After, not both.'), 'After');
            }
            if (!is_int($after) || $after < 0) {
                throw $this->createInvalidAfter();
            }
        }
        $member = $context->getMember();
        /** @var SiteTree $page */
        $page = $context->getRecord();
        $parent = $parentID ? $this->findParent($parentID, $member) : null;
        $this->checkValidParent($page, $parent);
        if ($parent && !$parent->canAddChildren($member)) {
            throw new ApiException(403, 'forbidden', _t(__CLASS__ . '.ADD_CHILDREN', 'You cannot add pages below this parent.'));
        }
        if (!$parentID !== !$page->ParentID && !SiteConfig::current_site_config()->canCreateTopLevel($member)) {
            throw new ApiException(403, 'forbidden', _t(__CLASS__ . '.TOP_LEVEL', 'You cannot add or remove pages at the top level.'));
        }
        $afterSort = array_key_exists('After', $data) ? $this->findAfterSort($page, $parentID, $after, $member) : null;
        $page->ParentID = $parentID;
        $page->Sort = array_key_exists('After', $data)
            ? $this->placeAfter($page, $afterSort)
            : $this->renumberSiblings($page, $position);
        // Forced, so that a move inside one parent still adds a draft version and the page shows as modified
        $page->write(false, false, true);
        return RecordRepresenter::singleton()->representWritten($context);
    }

    /**
     * Gives the Sort of the sibling to place the page after, or null for first. A sibling that is missing, hidden,
     * not a child of the new parent or the page itself give the same answer.
     */
    private function findAfterSort(SiteTree $page, int $parentID, int $after, Member $member): ?int
    {
        if ($after === 0) {
            return null;
        }
        $sibling = (string) $after === (string) $page->ID ? null : SiteTree::get()->filter(['ID' => $after, 'ParentID' => $parentID])->first();
        if (!$sibling || !$sibling->canView($member)) {
            throw $this->createInvalidAfter();
        }
        return (int) $sibling->Sort;
    }

    private function createInvalidAfter(): ApiException
    {
        return new ApiException(
            422,
            'validation_failed',
            _t(__CLASS__ . '.AFTER', 'After must be 0 or the ID of another page that is a child of the new parent.'),
            'After'
        );
    }

    /**
     * Shifts the siblings that come after the anchor up by two and puts the page in the gap, in two statements
     * whatever the sibling count. The first page of a parent has Sort 0, and SiteTree::onBeforeWrite() replaces a Sort
     * of 0, so the page never gets 0: it goes first with Sort 1 and every sibling shifts.
     */
    private function placeAfter(SiteTree $page, ?int $afterSort): int
    {
        $table = DataObject::getSchema()->tableName(SiteTree::class);
        $pageSort = ($afterSort ?? 0) + 1;
        DB::prepared_query(
            "UPDATE \"$table\" SET \"Sort\" = \"Sort\" + 2 WHERE \"ParentID\" = ? AND \"Sort\" >= ? AND \"ID\" <> ?",
            [$page->ParentID, $afterSort === null ? 0 : $pageSort, $page->ID]
        );
        DB::prepared_query("UPDATE \"$table\" SET \"Sort\" = ? WHERE \"ID\" = ?", [$pageSort, $page->ID]);
        return $pageSort;
    }

    /**
     * A parent that is missing and one that the user cannot view give the same answer.
     */
    private function findParent(int $parentID, Member $member): SiteTree
    {
        $parent = SiteTree::get()->byID($parentID);
        if (!$parent || !$parent->canView($member)) {
            throw new ApiException(422, 'validation_failed', _t(__CLASS__ . '.PARENT_MISSING', 'The parent page does not exist.'), 'ParentID');
        }
        return $parent;
    }

    private function checkValidParent(SiteTree $page, ?SiteTree $parent): void
    {
        if (!$parent) {
            if (!$page->config()->get('can_be_root')) {
                throw new ApiException(422, 'invalid_parent', _t(__CLASS__ . '.NOT_ROOT', 'This page type cannot be at the top level.'));
            }
            return;
        }
        // Jig sabotage switch, removed before the pull requests (see Sabotage)
        if (!Sabotage::isOn('move-skips-parent-check')) {
            for ($ancestor = $parent; $ancestor; $ancestor = $ancestor->ParentID ? SiteTree::get()->byID($ancestor->ParentID) : null) {
                if ((string) $ancestor->ID === (string) $page->ID) {
                    throw new ApiException(422, 'invalid_parent', _t(__CLASS__ . '.BELOW_ITSELF', 'A page cannot be moved below itself.'));
                }
            }
        }
        if (!in_array($page->ClassName, $parent->allowedChildren(), true)) {
            throw new ApiException(422, 'invalid_parent', _t(__CLASS__ . '.NOT_ALLOWED', 'The parent does not allow this page type.'));
        }
    }

    /**
     * Puts the page at the 1-based position (last without one) and numbers its siblings 1 to n in the draft table,
     * and gives the page's new Sort. It uses SQL because a write of each sibling would add a version.
     */
    private function renumberSiblings(SiteTree $page, ?int $position): int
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
        return (int) array_search($page->ID, $ids) + 1;
    }
}
