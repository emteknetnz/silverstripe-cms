<?php

namespace SilverStripe\CMS\Tests\Api\DuplicatePageTest;

use SilverStripe\Admin\Api\JobQueue;
use SilverStripe\Control\HTTPResponse;
use SilverStripe\Dev\TestOnly;
use SilverStripe\Security\Member;

class RecordingJobQueue implements JobQueue, TestOnly
{
    public static array $calls = [];

    public function queue(string $workClass, array $data, Member $member): HTTPResponse
    {
        RecordingJobQueue::$calls[] = [$workClass, $data, $member->ID];
        $body = '{"id":7,"status":"queued","progress":{"processed":0,"total":1},"links":{"self":"/admin/api/admin/jobs/7"}}';
        return HTTPResponse::create($body, 202)
            ->addHeader('Location', '/admin/api/admin/jobs/7')
            ->addHeader('Content-Type', 'application/json');
    }
}
