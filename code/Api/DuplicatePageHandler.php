<?php

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\JobQueue;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Configurable;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\Core\Injector\Injector;
use SilverStripe\ORM\DataObject;
use SilverStripe\Security\Member;

/**
 * Action duplicate: copies the page as a draft below the same parent, with its subtree when withChildren is true.
 */
class DuplicatePageHandler
{
    use Injectable;
    use Configurable;

    private static int $sync_limit = 50;

    public function handle(ApiContext $context, array $data): DataObject|HTTPResponse
    {
        foreach (array_keys($data) as $key) {
            if ($key !== 'withChildren') {
                throw new ApiException(422, 'field_not_writable', 'Only withChildren can be sent.', (string) $key);
            }
        }
        $withChildren = array_key_exists('withChildren', $data) ? $data['withChildren'] : false;
        if (!is_bool($withChildren)) {
            throw new ApiException(422, 'validation_failed', 'withChildren must be true or false.', 'withChildren');
        }
        $member = $context->getMember();
        $page = $context->getRecord();
        $parent = $page->ParentID ? SiteTree::get()->byID($page->ParentID) : null;
        if (!$page->canCreate($member, ['Parent' => $parent]) || ($parent && !$parent->canAddChildren($member))) {
            throw new ApiException(403, 'forbidden', 'You cannot add a page here.');
        }
        $count = 1;
        if ($withChildren) {
            $count += $this->countViewableDescendants($page, $member);
        }
        if ($count > $this->config()->get('sync_limit') && Injector::inst()->has(JobQueue::class)) {
            return Injector::inst()->get(JobQueue::class)->queue(DuplicateWork::class, ['id' => $page->ID, 'withChildren' => $withChildren], $member);
        }
        return DuplicateWork::create()->copy($page, $withChildren);
    }

    /**
     * AllChildren() is not filtered by canView(), so each page is checked here.
     *
     * @throws ApiException 403 for a page the member cannot view
     */
    private function countViewableDescendants(SiteTree $page, Member $member): int
    {
        $count = 0;
        foreach ($page->AllChildren() as $child) {
            if (!$child->canView($member)) {
                throw new ApiException(403, 'forbidden', 'A page below this one cannot be viewed, so the subtree cannot be copied.');
            }
            $count += 1 + $this->countViewableDescendants($child, $member);
        }
        return $count;
    }
}
