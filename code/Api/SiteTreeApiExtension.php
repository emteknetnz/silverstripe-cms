<?php

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\CMS\Model\SiteTree;
use ReflectionMethod;
use SilverStripe\Core\Config\Config;
use SilverStripe\Core\Extension;
use SilverStripe\Security\Member;
use SilverStripe\Security\Permission;
use SilverStripe\SiteConfig\SiteConfig;
use SilverStripe\Versioned\Versioned;

/**
 * Adds meta.access to a page: the view and edit rule that applies after inheritance, and the record it comes from.
 * Adds filterApiViewable(), the batch form of canView() that the list endpoint calls.
 *
 * @extends Extension<SiteTree>
 */
class SiteTreeApiExtension extends Extension
{
    /**
     * Extensions on SiteTree whose canView() is known not to change the answer that the batch gives.
     * Versioned is replaced by a check of non_live_permissions, and RealMe defers for any member with an ID.
     */
    private static array $batch_safe_extensions = [
        Versioned::class,
        'SilverStripe\\RealMe\\Extension\\SiteTreeExtension',
    ];

    /** @var array<string, bool> */
    private array $isBatchableByClass = [];

    /**
     * The records that the member may view, in their order, answered in a fixed number of queries per batch.
     * Each answer equals canView(), because a case the batch rules do not cover goes through canView().
     *
     * @param SiteTree[] $records
     * @return SiteTree[]
     */
    public function filterApiViewable(array $records, Member $member): array
    {
        $isBatchPossible = $this->canExtensionsBeBatched($member);
        $batchable = [];
        foreach ($records as $index => $record) {
            if ($isBatchPossible && $this->isBatchable($record)) {
                $batchable[$index] = $record;
            }
        }
        $viewable = $this->findViewableIDs($batchable, $member);
        $result = [];
        foreach ($records as $index => $record) {
            if (isset($batchable[$index]) ? isset($viewable[$record->ID]) : $record->canView($member)) {
                $result[] = $record;
            }
        }
        return $result;
    }

    /**
     * @param SiteTree[] $records
     * @return array<int, true>
     */
    private function findViewableIDs(array $records, Member $member): array
    {
        if (!$records) {
            return [];
        }
        $ids = array_map(fn (SiteTree $record) => $record->ID, array_values($records));
        if (Permission::checkMember($member, ['ADMIN', 'SITETREE_VIEW_ALL'])) {
            return array_fill_keys($ids, true);
        }
        $allowed = $this->getOwner()->getPermissionChecker()->canViewMultiple($ids, $member);
        $orphanIDs = $this->findOrphanIDs($records);
        $viewable = [];
        foreach ($ids as $id) {
            if (!empty($allowed[$id]) && !isset($orphanIDs[$id])) {
                $viewable[$id] = true;
            }
        }
        return $viewable;
    }

    /**
     * Pages whose parent chain is broken, which canView() refuses.
     * Costs one query for each level of the tree above the records.
     *
     * @param SiteTree[] $records
     * @return array<int, true>
     */
    private function findOrphanIDs(array $records): array
    {
        $parentOf = [];
        foreach ($records as $record) {
            $parentOf[$record->ID] = $record->ParentID;
        }
        $pending = array_diff(array_unique(array_filter($parentOf)), array_keys($parentOf));
        while ($pending) {
            $found = SiteTree::get()->byIDs($pending)->sort(null)->map('ID', 'ParentID')->toArray();
            foreach ($pending as $id) {
                $parentOf[$id] = $found[$id] ?? null;
            }
            $pending = array_diff(array_unique(array_filter($found)), array_keys($parentOf));
        }
        $isOrphan = function ($id) use (&$isOrphan, $parentOf): bool {
            return $id && (($parentOf[$id] ?? null) === null || $isOrphan($parentOf[$id]));
        };
        $orphanIDs = [];
        foreach ($records as $record) {
            if ($isOrphan($record->ParentID)) {
                $orphanIDs[$record->ID] = true;
            }
        }
        return $orphanIDs;
    }

    private function canExtensionsBeBatched(Member $member): bool
    {
        $safe = Config::inst()->get(static::class, 'batch_safe_extensions');
        foreach ($this->getOwner()->getExtensionInstances() as $name => $extension) {
            $isSafe = in_array($name, $safe, true) || in_array(get_class($extension), $safe, true);
            if (!$isSafe && (method_exists($extension, 'canView') || method_exists($extension, 'canViewNonLive'))) {
                return false;
            }
        }
        // Versioned refuses a draft-only page to a member without non_live_permissions, a rule per record that the batch does not run
        return !Versioned::get_draft_site_secured()
            || Permission::checkMember($member, Config::inst()->get(SiteTree::class, 'non_live_permissions'));
    }

    /**
     * A subclass that overrides canView() or the non-live permissions has its own rule.
     */
    private function isBatchable(SiteTree $record): bool
    {
        $class = get_class($record);
        $this->isBatchableByClass[$class] ??= (new ReflectionMethod($record, 'canView'))->getDeclaringClass()->getName() === SiteTree::class
            && Config::inst()->get($class, 'non_live_permissions') === Config::inst()->get(SiteTree::class, 'non_live_permissions');
        return $this->isBatchableByClass[$class];
    }

    public function updateApiMeta(array &$meta, ?Member $member): void
    {
        $meta['access'] = [
            'view' => $this->findEffectiveRule('CanViewType'),
            'edit' => $this->findEffectiveRule('CanEditType'),
        ];
    }

    /**
     * @return array{type: string, from: string}
     */
    private function findEffectiveRule(string $field): array
    {
        $page = $this->getOwner();
        while ($page && $page->$field === 'Inherit') {
            $page = $page->ParentID ? SiteTree::get_by_id($page->ParentID) : null;
        }
        $registry = ResourceRegistry::singleton();
        if ($page) {
            return ['type' => $page->$field, 'from' => $registry->findByAddress('cms', 'pages')->getRecordLink($page)];
        }
        $config = SiteConfig::current_site_config();
        return ['type' => $config->$field, 'from' => $registry->findByAddress('siteconfig', 'site-config')->getRecordLink($config)];
    }
}
