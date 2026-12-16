<?php

namespace SilverStripe\CMS\Forms;

class AnchorLinkFormFactory extends InternalLinkFormFactory
{
    protected function getFormFields($controller, $name, $context)
    {
        $fields = parent::getFormFields($controller, $name, $context);

        // Ensure current page is selected
        $pageIDField = $fields->dataFieldByName('PageID');
        $pageIDField->setValue((int)$context['ItemID']);

        // Get anchor selector field
        // The link text, when the context asks for it, stays beside the page
        $fields->insertAfter(
            $fields->dataFieldByName('Text') ? 'Text' : 'PageID',
            AnchorSelectorField::create('Anchor', _t(__CLASS__.'.ANCHORVALUE', 'Anchor'))
        );
        return $fields;
    }

    public function getRequiredContext()
    {
        return array_merge(parent::getRequiredContext(), [ 'ItemID' ]);
    }
}
