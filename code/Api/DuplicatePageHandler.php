<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiContext;
use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\JobRunner;
use SilverStripe\Admin\Dev\Sabotage;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Config\Configurable;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\ORM\DataObject;
use SilverStripe\Security\Member;

/**
 * The duplicate action: copies the page as a draft below the same parent, with its subtree when withChildren is true.
 */
class DuplicatePageHandler
{
    use Injectable;
    use Configurable;

    /**
     * The most pages that a copy makes in the request when a job queue is bound
     */
    private static int $sync_limit = 50;

    public function handle(ApiContext $context, array $data): DataObject|HTTPResponse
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
        $count = 1 + ($withChildren ? $this->countViewableDescendants($page, $member) : 0);
        if ($count <= $this->config()->get('sync_limit')) {
            return DuplicateWork::create()->copy($page, $withChildren);
        }
        $result = JobRunner::create()->queueOrRun(DuplicateWork::class, ['id' => $page->ID, 'withChildren' => $withChildren], $member);
        if ($result instanceof HTTPResponse) {
            return $result;
        }
        return SiteTree::get()->byID(basename($result['target']));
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
            if (!Sabotage::isOn('duplicate-copies-hidden') && !$child->canView($member)) {
                throw new ApiException(
                    403,
                    'forbidden',
                    _t(__CLASS__ . '.HIDDEN_CHILD', 'A page below this one cannot be viewed, so the subtree cannot be copied.')
                );
            }
            $count += 1 + $this->countViewableDescendants($child, $member);
        }
        return $count;
    }
}
