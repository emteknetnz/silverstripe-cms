<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ApiException;
use SilverStripe\Admin\Api\CollectionActionHandler;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Core\Injector\Injectable;
use SilverStripe\Security\Member;

/**
 * The suggest-url-segment collection action: the segment that a save of the title below the parent would give.
 * It stores nothing.
 */
class SuggestUrlSegmentHandler implements CollectionActionHandler
{
    use Injectable;

    public function handle(array $action, array $data, Member $member): HTTPResponse
    {
        $title = $data['Title'] ?? null;
        if (!is_string($title) || $title === '') {
            throw $this->createInvalid('Title', _t(__CLASS__ . '.TITLE', 'The title must be a non-empty string.'));
        }
        $parentID = $data['ParentID'] ?? null;
        if (!is_int($parentID) || $parentID < 0) {
            throw $this->createInvalid('ParentID', _t(__CLASS__ . '.PARENT_ID', 'The parent must be a whole number, 0 for the root.'));
        }
        $id = $data['id'] ?? 0;
        if (!is_int($id) || $id < 0) {
            throw $this->createInvalid('id', _t(__CLASS__ . '.ID', 'The id must be a whole number.'));
        }
        if ($parentID > 0 && !SiteTree::get_by_id($parentID)?->canView($member)) {
            throw $this->createInvalid('ParentID', _t(__CLASS__ . '.PARENT_MISSING', 'The parent page does not exist.'));
        }
        if ($id > 0 && !SiteTree::get_by_id($id)?->canView($member)) {
            throw new ApiException(404, 'not_found', _t(__CLASS__ . '.NOT_FOUND', 'The resource does not exist.'));
        }
        // An unsaved page that has the ID of the page: its own row does not clash with it
        $page = SiteTree::create();
        $page->ID = $id;
        $page->ParentID = $parentID;
        $page->URLSegment = $page->generateURLSegment($title);
        $count = 2;
        while (!$page->validURLSegment()) {
            $page->URLSegment = preg_replace('/-[0-9]+$/', '', $page->URLSegment) . '-' . $count;
            $count++;
        }
        return HTTPResponse::create(json_encode(['URLSegment' => $page->URLSegment], JSON_UNESCAPED_SLASHES), 200)
            ->addHeader('Content-Type', 'application/json')
            ->addHeader('Cache-Control', 'no-store');
    }

    private function createInvalid(string $field, string $message): ApiException
    {
        return new ApiException(422, 'validation_failed', $message, $field);
    }
}
