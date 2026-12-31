<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use SilverStripe\Security\DefaultPermissionChecker;
use SilverStripe\Security\Member;

/**
 * Asks the view and the edit rule of the root once for each member.
 * It holds its answers for as long as it lives, so it is for one batch check only.
 */
class MemoisedRootPermissionChecker implements DefaultPermissionChecker
{
    /**
     * @var array<int, bool>
     */
    private array $canEditByMemberID = [];

    /**
     * @var array<int, bool>
     */
    private array $canViewByMemberID = [];

    public function __construct(private DefaultPermissionChecker $checker)
    {
    }

    public function canEdit(?Member $member = null): bool
    {
        return $this->canEditByMemberID[$member->ID ?? 0] ??= (bool) $this->checker->canEdit($member);
    }

    public function canView(?Member $member = null): bool
    {
        return $this->canViewByMemberID[$member->ID ?? 0] ??= (bool) $this->checker->canView($member);
    }

    public function canDelete(?Member $member = null): bool
    {
        return (bool) $this->checker->canDelete($member);
    }

    public function canCreate(?Member $member = null): bool
    {
        return (bool) $this->checker->canCreate($member);
    }
}
