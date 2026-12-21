<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\Operations\RecordOperationHandler;
use SilverStripe\Admin\Api\Records\RecordRepresenter;
use SilverStripe\Admin\Api\Records\RecordWriter;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\ORM\DataList;
use SilverStripe\Security\Member;

/**
 * The duplicate operation: copies the page as a draft below the same parent, with its subtree when withChildren is true.
 */
class DuplicatePageHandler implements RecordOperationHandler
{
    use Injectable;

    public function handle(ApiContext $context, array $data): array
    {
        foreach (array_keys($data) as $key) {
            if ($key !== 'withChildren') {
                throw new ApiException(422, 'field_not_writable', _t(__CLASS__ . '.KEY', 'Only withChildren can be sent.'), (string) $key);
            }
        }
        $withChildren = $data['withChildren'] ?? false;
        if (!is_bool($withChildren)) {
            throw new ApiException(422, 'validation_failed', _t(__CLASS__ . '.WITH_CHILDREN', 'withChildren must be true or false.'), 'withChildren');
        }
        $member = $context->getMember();
        /** @var SiteTree $page */
        $page = $context->getRecord();
        $parent = $page->ParentID ? SiteTree::get()->byID($page->ParentID) : null;
        if (!$page->canCreate($member, ['Parent' => $parent]) || ($parent && !$parent->canAddChildren($member))) {
            throw new ApiException(403, 'forbidden', _t(__CLASS__ . '.FORBIDDEN', 'You cannot add a page here.'));
        }
        if ($withChildren) {
            $this->checkDescendantsViewable($page, $member);
        }
        $copy = $this->copy($page, $withChildren);
        $entry = ResourceRegistry::singleton()->findForClass($copy::class) ?? $context->getEntry();
        return RecordRepresenter::singleton()->representWritten(ApiContext::create($member, $entry, $copy, false));
    }

    /**
     * Runs in one transaction, so a failure part way copies nothing.
     */
    private function copy(SiteTree $page, bool $withChildren): SiteTree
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

    /**
     * AllChildren() is not filtered by canView(), so each page is checked here.
     *
     * @throws ApiException 403 for a page the member cannot view
     */
    private function checkDescendantsViewable(SiteTree $page, Member $member): void
    {
        foreach ($page->AllChildren() as $child) {
            // Jig sabotage switch, removed before the pull requests (see Sabotage)
            if (!Sabotage::isOn('duplicate-copies-hidden') && !$child->canView($member)) {
                throw new ApiException(
                    403,
                    'forbidden',
                    _t(__CLASS__ . '.HIDDEN_CHILD', 'A page below this one cannot be viewed, so the subtree cannot be copied.')
                );
            }
            $this->checkDescendantsViewable($child, $member);
        }
    }
}
