<?php

namespace SilverStripe\CMS\Api;

use SilverStripe\Admin\Api\ResourceRegistry;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\Core\Extension;
use SilverStripe\Security\Member;
use SilverStripe\SiteConfig\SiteConfig;

/**
 * Adds meta.access to a page: the view and edit rule that applies after inheritance, and the record it comes from.
 *
 * @extends Extension<SiteTree>
 */
class SiteTreeApiExtension extends Extension
{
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
