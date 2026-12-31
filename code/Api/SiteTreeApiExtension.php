<?php

declare(strict_types=1);

namespace SilverStripe\CMS\Api;

use ReflectionMethod;
use WeakMap;
use SilverStripe\Admin\Api\Records\HierarchyResolver;
use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\Admin\LeftAndMain;
use SilverStripe\CMS\Controllers\CMSMain;
use SilverStripe\CMS\Forms\SiteTreeURLSegmentField;
use SilverStripe\CMS\Model\RedirectorPage;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Control\Controller;
use SilverStripe\Core\Config\Config;
use SilverStripe\Core\Extension;
use SilverStripe\Forms\FieldList;
use SilverStripe\Forms\SelectField;
use SilverStripe\ORM\FieldType\DBField;
use SilverStripe\Security\InheritedPermissions;
use SilverStripe\Security\Member;
use SilverStripe\Security\Permission;
use SilverStripe\Security\PermissionChecker;
use SilverStripe\Versioned\Versioned;

/**
 * What the pages resource adds to a page, in meta, in the forms and in the batch permission checks.
 *
 * @extends Extension<SiteTree>
 */
class SiteTreeApiExtension extends Extension
{
    /**
     * For each access picker of the settings form, the field and the value that it shows for
     */
    private const ACCESS_PICKERS = [
        'ViewerGroups' => ['CanViewType', InheritedPermissions::ONLY_THESE_USERS],
        'ViewerMembers' => ['CanViewType', InheritedPermissions::ONLY_THESE_MEMBERS],
        'EditorGroups' => ['CanEditType', InheritedPermissions::ONLY_THESE_USERS],
        'EditorMembers' => ['CanEditType', InheritedPermissions::ONLY_THESE_MEMBERS],
    ];

    /**
     * For each target field of a redirector page, by form field name, the RedirectionType that it shows for
     */
    private const REDIRECT_TARGETS = [
        'LinkToID' => 'Internal',
        'ExternalURL' => 'External',
        'LinkToFile' => 'File',
    ];

    /**
     * Extensions on SiteTree whose canView() does not change the answer of the batch. Versioned is covered by the
     * non_live_permissions check in canBatch().
     *
     * @var string[]
     */
    private static array $batch_safe_extensions = [
        Versioned::class,
        // Its canView() only gives the answer of the batch
        SiteTreeApiExtension::class,
    ];

    /**
     * @var array<string, bool>
     */
    private array $isBatchableByClass = [];

    /**
     * The extension instance is shared by every page, so what onPrepareApiListPage() found is kept per record and
     * dies with it. For each column, the access rule as the type and the ID of the page that holds it, 0 for the
     * site config.
     *
     * @var WeakMap<SiteTree, array<string, array{type: string, id: string}>>|null
     */
    private ?WeakMap $preparedAccess = null;

    /**
     * For each record, whether each member ID may delete it.
     *
     * @var WeakMap<SiteTree, array<int|string, bool>>|null
     */
    private ?WeakMap $preparedDeletable = null;

    /**
     * For each record, whether each member ID may view it.
     *
     * @var WeakMap<SiteTree, array<int|string, bool>>|null
     */
    private ?WeakMap $preparedViewable = null;

    /**
     * The IDs of the rows that the member may view, in a fixed number of queries for the batch. Each answer equals
     * canView(), because a row that the batch rules do not cover goes through canView() on its own record.
     *
     * @param array<int, array<string, mixed>> $rows The ID, ClassName, CanViewType and ParentID of each page
     * @return int[]
     */
    public function filterApiViewable(array $rows, Member $member): array
    {
        $canBatch = $this->canBatch($member);
        $batchable = [];
        $fallbackIDs = [];
        foreach ($rows as $index => $row) {
            if ($canBatch && $this->isBatchable((string) $row['ClassName'])) {
                $batchable[$index] = $row;
            } else {
                $fallbackIDs[] = (int) $row['ID'];
            }
        }
        $viewable = $this->findViewableIDs($batchable, $member);
        $fallbacks = $fallbackIDs ? SiteTree::get()->byIDs($fallbackIDs)->sort(null)->toArray() : [];
        $fallbackViewable = [];
        foreach ($fallbacks as $record) {
            if ($record->canView($member)) {
                $fallbackViewable[(int) $record->ID] = true;
            }
        }
        $result = [];
        foreach ($rows as $index => $row) {
            $id = (int) $row['ID'];
            if (isset($batchable[$index]) ? isset($viewable[$id]) : isset($fallbackViewable[$id])) {
                $result[] = $id;
            }
        }
        return $result;
    }

    /**
     * Reads for a page of rows what each row would query for its flags and its access rule: the edit and delete
     * permissions of the batch, and the ancestors that the rules are inherited from.
     *
     * @param SiteTree[] $records
     */
    public function onPrepareApiListPage(array $records, Member $member): void
    {
        $ids = array_map(fn (SiteTree $record) => $record->ID, $records);
        // A row's operations ask canView(), which SITETREE_EDIT_ALL does not answer
        $this->prepareViewable($records, $member);
        if (!Permission::checkMember($member, ['ADMIN', 'SITETREE_EDIT_ALL'])) {
            $deletable = $this->checkWithMemoisedRoot(function (PermissionChecker $checker) use ($ids, $member) {
                $checker->canEditMultiple($ids, $member, false);
                // canDeleteMultiple() never caches its answer, so each record gets its own through canDelete()
                return $checker->canDeleteMultiple($ids, $member, false);
            });
            foreach ($records as $record) {
                $record->setApiPreparedDeletable($member, !empty($deletable[$record->ID]));
            }
        }
        $pages = [];
        foreach ($records as $record) {
            $pages[$record->ID] = $record;
        }
        $parentIDs = $this->findMissingParentIDs($pages, $pages);
        while ($parentIDs) {
            $found = SiteTree::get()->byIDs($parentIDs)->sort(null)->setQueriedColumns(['ParentID', 'CanViewType', 'CanEditType']);
            $loaded = [];
            foreach ($found as $page) {
                $loaded[$page->ID] = $page;
            }
            $pages += $loaded;
            // An ID that is not found has no page above it, so its rule comes from the site config
            $parentIDs = $this->findMissingParentIDs($loaded, $pages);
        }
        foreach ($records as $record) {
            foreach (['CanViewType', 'CanEditType'] as $column) {
                $record->setApiPreparedAccess($column, $this->findRuleHolder($pages, $record, $column));
            }
        }
    }

    public function setApiPreparedDeletable(Member $member, bool $isDeletable): void
    {
        $this->preparedDeletable ??= new WeakMap();
        $owner = $this->getOwner();
        $this->preparedDeletable[$owner] = [$member->ID => $isDeletable] + ($this->preparedDeletable[$owner] ?? []);
    }

    public function setApiPreparedViewable(Member $member, bool $isViewable): void
    {
        $this->preparedViewable ??= new WeakMap();
        $owner = $this->getOwner();
        $this->preparedViewable[$owner] = [$member->ID => $isViewable] + ($this->preparedViewable[$owner] ?? []);
    }

    /**
     * @param array{type: string, id: string} $holder
     */
    public function setApiPreparedAccess(string $column, array $holder): void
    {
        $this->preparedAccess ??= new WeakMap();
        $owner = $this->getOwner();
        $this->preparedAccess[$owner] = [$column => $holder] + ($this->preparedAccess[$owner] ?? []);
    }

    public function getApiUnpublishConfirm(Member $member): string
    {
        if ($this->getOwner()->isHomePage()) {
            return $this->getHomePageWarning();
        }
        return $this->breakLines(_t(
            SiteTree::class . '.UNPUBLISH_CONFIRM',
            'Are you sure you want to remove your page from the published site?'
            . '\n\nThis page will still be available in the sitetree as draft.'
        ));
    }

    public function getApiArchiveConfirm(Member $member): string
    {
        $page = $this->getOwner();
        if ($page->isHomePage()) {
            return $this->getHomePageWarning();
        }
        $entry = ResourceRegistry::singleton()->findForClass(SiteTree::class);
        // Counts the children that the member cannot view, because archive removes them too
        if (HierarchyResolver::singleton()->findParentIDsWithChildren($entry, [$page->ID])) {
            return $this->breakLines(_t(
                CMSMain::class . '.ArchiveWarningWithChildren',
                'Warning: This page and all of its child pages will be unpublished before being sent to the archive.'
                . '\n\nAre you sure you want to proceed?'
            ));
        }
        if (!$page->isPublished()) {
            return $this->breakLines(_t(
                CMSMain::class . '.ArchiveWarningDraft',
                'This page will be sent to the archive.\n\nAre you sure you want to proceed?'
            ));
        }
        return $this->breakLines(_t(
            CMSMain::class . '.ArchiveWarning',
            'Warning: This page will be unpublished before being sent to the archive.'
            . '\n\nAre you sure you want to proceed?'
        ));
    }

    /**
     * The answer of the batch for the member of onPrepareApiListPage(), which equals what canView() works out.
     */
    protected function canView(?Member $member = null): ?bool
    {
        return $member ? (($this->preparedViewable[$this->getOwner()] ?? [])[$member->ID] ?? null) : null;
    }

    /**
     * The answer of the batch for the member that onPrepareApiListPage() read it for, which equals what canDelete() works out.
     */
    protected function canDelete(?Member $member = null): ?bool
    {
        return $member ? (($this->preparedDeletable[$this->getOwner()] ?? [])[$member->ID] ?? null) : null;
    }

    /**
     * @param array<string, mixed> $meta
     */
    protected function updateApiMeta(array &$meta, Member $member): void
    {
        $meta['access'] = [
            'view' => $this->findAccess('CanViewType'),
            'edit' => $this->findAccess('CanEditType'),
        ];
        $meta['can']['addChildren'] = $this->getOwner()->canAddChildren($member);
        $meta['typeTitle'] = $this->getOwner()->i18n_singular_name();
        // Only a record has meta.slots, and a list row must cost no query of its own
        if (isset($meta['slots']) && $this->getOwner()->exists()) {
            $meta['page'] = $this->createPageMeta();
        }
    }

    /**
     * A new page gets a default title, so SiteTree::onBeforeWrite() makes its URLSegment from
     * that title, and makes it again when the page is renamed, instead of an empty segment made unique as "-2"
     */
    protected function populateApiDefaults(): void
    {
        $page = $this->getOwner();
        if ($page->Title) {
            return;
        }
        $page->Title = _t(
            LeftAndMain::class . '.NEW_RECORD',
            'New {recordtype}',
            ['recordtype' => $page->i18n_singular_name()]
        );
    }

    protected function updateApiFormFields(FieldList $fields, Member $member, string $variant): void
    {
        if ($variant === '' && $this->getOwner() instanceof RedirectorPage) {
            foreach (SiteTreeApiExtension::REDIRECT_TARGETS as $name => $type) {
                $showWhen = ['field' => 'RedirectionType', 'values' => [$type]];
                $fields->dataFieldByName($name)?->setSchemaData(['data' => ['showWhen' => $showWhen]]);
            }
        }
        if ($variant === '') {
            $this->describeUrlSegment($fields);
        }
        if ($variant !== 'settings') {
            return;
        }
        if (!Permission::checkMember($member, 'SITETREE_REORGANISE')) {
            $fields->removeByName('ParentID');
        }
        // A plain string is cast as HTML, which the schema sends as {"html": ...}. A read-only copy keeps a DBField
        $description = DBField::create_field('Text', _t(
            SiteTree::class . '.ALERTCLASSNAME',
            'The page type will be updated after the page is saved'
        ));
        $fields->dataFieldByName('ClassName')?->setDescription($description); // @phpstan-ignore argument.type
        foreach (SiteTreeApiExtension::ACCESS_PICKERS as $name => [$column, $value]) {
            $showWhen = ['field' => $column, 'values' => [$value]];
            $fields->dataFieldByName($name)?->setSchemaData(['data' => ['showWhen' => $showWhen]]);
        }
        $this->describeInheritedRules($fields);
    }

    /**
     * Gives the URL segment field what its component needs, under keys that the served schema keeps
     */
    private function describeUrlSegment(FieldList $fields): void
    {
        $field = $fields->dataFieldByName('URLSegment');
        if (!$field instanceof SiteTreeURLSegmentField) {
            return;
        }
        $page = $this->getOwner();
        $helper = [
            'kind' => 'url-segment',
            'resource' => ResourceRegistry::singleton()->findForClass(SiteTree::class)->getAddress(),
            'operation' => 'suggest-url-segment',
            'parent' => (int) $page->ParentID,
        ];
        if ($page->exists()) {
            $helper['id'] = (int) $page->ID;
        }
        $field->setSchemaData(['data' => [
            'helper' => $helper,
            'segment' => [
                'prefix' => $field->getURLPrefix(),
                'suffix' => (string) $field->getURLSuffix(),
                'defaultUrl' => (string) $field->getDefaultURL(),
                'isPublished' => $page->exists() && $page->isPublished(),
                'isHomePage' => $page->isHomePage(),
            ],
        ]]);
        $helpText = trim((string) $field->getHelpText());
        if ($helpText !== '') {
            $field->setDescription(DBField::create_field('Text', $helpText)); // @phpstan-ignore argument.type
        }
    }

    private function describeInheritedRules(FieldList $fields): void
    {
        foreach (['CanViewType', 'CanEditType'] as $column) {
            $field = $fields->dataFieldByName($column);
            if (!$field instanceof SelectField) {
                continue;
            }
            if ($this->getOwner()->$column !== InheritedPermissions::INHERIT) {
                continue;
            }
            $label = $this->findInheritedRuleText($field, $column);
            if ($label === null) {
                continue;
            }
            $description = DBField::create_field('Text', _t(
                SiteTree::class . '.INHERITED_RULE',
                'The inherited rule is: {rule}',
                ['rule' => $label]
            ));
            $field->setDescription($description); // @phpstan-ignore argument.type
        }
    }

    /**
     * The words for the rule that the column inherits, or null when the field has no option for it
     */
    private function findInheritedRuleText(SelectField $field, string $column): ?string
    {
        $type = $this->findAccess($column)['type'];
        if ($type === InheritedPermissions::ONLY_THESE_MEMBERS) {
            return _t(SiteTree::class . '.INHERITED_USERS', 'Only chosen users');
        }
        if ($type !== InheritedPermissions::ONLY_THESE_USERS) {
            return $field->getSource()[$type] ?? null;
        }
        $holderID = $this->findHolder($column)['id'];
        $holder = $holderID ? SiteTree::get_by_id($holderID) : $this->getOwner()->getSiteConfig();
        $groups = $column === 'CanViewType' ? $holder->ViewerGroups() : $holder->EditorGroups();
        $titles = $groups->sort('Title')->column('Title');
        return _t(
            SiteTree::class . '.INHERITED_GROUPS',
            'Only these groups: {groups}',
            ['groups' => $titles ? implode(', ', $titles) : _t(SiteTree::class . '.INHERITED_GROUPS_NONE', 'none')]
        );
    }

    /**
     * @return array{previewUrl: string}
     */
    private function createPageMeta(): array
    {
        $page = $this->getOwner();
        return [
            'previewUrl' => Controller::join_links((string) $page->PreviewLink(), '?stage=Stage&CMSPreview=1'),
        ];
    }

    private function getHomePageWarning(): string
    {
        return _t(
            SiteTree::class . '.REMOVE_HOMEPAGE_WARNING',
            'Warning: This page is the home page. Visitors will not be able to view it.'
        );
    }

    /**
     * The YAML strings of these messages are single-quoted, so they hold a backslash and an n for each line break.
     */
    private function breakLines(string $message): string
    {
        return str_replace('\n', "\n", $message);
    }

    /**
     * @return array{type: string, from: string}
     */
    private function findAccess(string $column): array
    {
        $holder = $this->findHolder($column);
        $registry = ResourceRegistry::singleton();
        if ($holder['id']) {
            return ['type' => $holder['type'], 'from' => $registry->findForClass(SiteTree::class)->getLink($holder['id'])];
        }
        $config = $this->getOwner()->getSiteConfig();
        return ['type' => (string) $config->$column, 'from' => $registry->findForClass($config::class)->getRecordLink($config)];
    }

    /**
     * @return array{type: string, id: string}
     */
    private function findHolder(string $column): array
    {
        return ($this->preparedAccess[$this->getOwner()] ?? [])[$column] ?? $this->findRuleHolder([], $this->getOwner(), $column);
    }

    /**
     * The first page up the tree from the page whose value is not Inherit holds the rule, else the site config does.
     * A page that the loaded pages do not hold is read from the database.
     *
     * @param array<int|string, SiteTree> $loaded
     * @return array{type: string, id: string}
     */
    private function findRuleHolder(array $loaded, SiteTree $page, string $column): array
    {
        while (true) {
            $type = (string) $page->$column;
            if ($type !== '' && $type !== InheritedPermissions::INHERIT) {
                return ['type' => $type, 'id' => (string) $page->ID];
            }
            if (!$page->ParentID) {
                return ['type' => '', 'id' => '0'];
            }
            $parent = $loaded[$page->ParentID] ?? ($loaded ? null : SiteTree::get_by_id($page->ParentID));
            if (!$parent) {
                return ['type' => '', 'id' => '0'];
            }
            $page = $parent;
        }
    }

    /**
     * @param array<int|string, SiteTree> $pages The pages whose parents are wanted
     * @param array<int|string, SiteTree> $known The pages that are already loaded
     * @return array<int, int|string>
     */
    private function findMissingParentIDs(array $pages, array $known): array
    {
        $parentIDs = [];
        foreach ($pages as $page) {
            if ($page->ParentID && !isset($known[$page->ParentID])) {
                $parentIDs[$page->ParentID] = $page->ParentID;
            }
        }
        return array_values($parentIDs);
    }

    /**
     * @param array<int, array<string, mixed>> $rows
     * @return array<int, true>
     */
    private function findViewableIDs(array $rows, Member $member): array
    {
        if (!$rows) {
            return [];
        }
        $ids = array_map(fn (array $row) => (int) $row['ID'], array_values($rows));
        if (Permission::checkMember($member, ['ADMIN', 'SITETREE_VIEW_ALL'])) {
            return array_fill_keys($ids, true);
        }
        $allowed = $this->checkWithMemoisedRoot(
            fn (PermissionChecker $checker) => $checker->canViewMultiple($ids, $member, false)
        );
        $orphanIDs = $this->findOrphanIDs($rows);
        $viewable = [];
        foreach ($ids as $id) {
            if (!empty($allowed[$id]) && !isset($orphanIDs[$id])) {
                $viewable[$id] = true;
            }
        }
        return $viewable;
    }

    /**
     * @param SiteTree[] $records
     */
    private function prepareViewable(array $records, Member $member): void
    {
        if (!$this->canBatch($member)) {
            return;
        }
        $batchable = array_filter($records, fn (SiteTree $record) => $this->isBatchable($record::class));
        $rows = array_map(fn (SiteTree $record) => ['ID' => $record->ID, 'ParentID' => $record->ParentID], $batchable);
        $viewable = $this->findViewableIDs($rows, $member);
        foreach ($batchable as $record) {
            $record->setApiPreparedViewable($member, isset($viewable[$record->ID]));
        }
    }

    /**
     * Runs a batch check of the page permissions that asks the root rule once for each member, not once for each row
     * that inherits it.
     *
     * @param callable(PermissionChecker): array $check
     */
    private function checkWithMemoisedRoot(callable $check): array
    {
        $checker = $this->getOwner()->getPermissionChecker();
        $root = $checker instanceof InheritedPermissions ? $checker->getDefaultPermissions() : null;
        if ($root) {
            $checker->setDefaultPermissions(new MemoisedRootPermissionChecker($root));
        }
        try {
            return $check($checker);
        } finally {
            if ($root) {
                $checker->setDefaultPermissions($root);
            }
        }
    }

    /**
     * The pages whose parent chain is broken, which canView() refuses. Costs one query for each level above the rows.
     *
     * @param array<int, array<string, mixed>> $rows
     * @return array<int, true>
     */
    private function findOrphanIDs(array $rows): array
    {
        $parentOf = [];
        foreach ($rows as $row) {
            $parentOf[(int) $row['ID']] = (int) $row['ParentID'];
        }
        $pending = array_diff(array_unique(array_filter($parentOf)), array_keys($parentOf));
        while ($pending) {
            $found = SiteTree::get()->byIDs($pending)->sort(null)->map('ID', 'ParentID')->toArray();
            foreach ($pending as $id) {
                $parentOf[$id] = isset($found[$id]) ? (int) $found[$id] : null;
            }
            $pending = array_diff(array_unique(array_filter($found)), array_keys($parentOf));
        }
        $isOrphan = function ($id) use (&$isOrphan, $parentOf): bool {
            return $id && (($parentOf[$id] ?? null) === null || $isOrphan($parentOf[$id]));
        };
        $orphanIDs = [];
        foreach ($rows as $row) {
            if ($isOrphan((int) $row['ParentID'])) {
                $orphanIDs[(int) $row['ID']] = true;
            }
        }
        return $orphanIDs;
    }

    private function canBatch(Member $member): bool
    {
        $safe = (array) Config::inst()->get(static::class, 'batch_safe_extensions');
        foreach ($this->getOwner()->getExtensionInstances() as $name => $extension) {
            $isSafe = in_array($name, $safe, true) || in_array($extension::class, $safe, true);
            if (!$isSafe && (method_exists($extension, 'canView') || method_exists($extension, 'canViewNonLive'))) {
                return false;
            }
        }
        // Versioned refuses a draft-only page to a member without non_live_permissions, a rule per record
        return !Versioned::get_draft_site_secured()
            || Permission::checkMember($member, (array) Config::inst()->get(SiteTree::class, 'non_live_permissions'));
    }

    /**
     * A subclass that overrides canView() or the non-live permissions has its own rule.
     */
    private function isBatchable(string $class): bool
    {
        $this->isBatchableByClass[$class] ??= (new ReflectionMethod($class, 'canView'))->getDeclaringClass()->getName() === SiteTree::class
            && Config::inst()->get($class, 'non_live_permissions') === Config::inst()->get(SiteTree::class, 'non_live_permissions');
        return $this->isBatchableByClass[$class];
    }
}
