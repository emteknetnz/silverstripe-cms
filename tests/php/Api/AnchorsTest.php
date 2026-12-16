<?php

namespace SilverStripe\CMS\Tests\Api;

use SilverStripe\Admin\Tests\Contract\PageApiTestCase;
use SilverStripe\CMS\Model\SiteTree;
use SilverStripe\CMS\Tests\Api\AnchorsTest\ExtraAnchorExtension;

class AnchorsTest extends PageApiTestCase
{
    protected static $required_extensions = [
        SiteTree::class => [ExtraAnchorExtension::class],
    ];

    private function anchorsUrl(SiteTree|int $page, string $query = ''): string
    {
        return $this->pageUrl($page, '/anchors') . $query;
    }

    public function testAnchorsAnswerTheUniqueAnchorNamesOfThePagesDraftContent(): void
    {
        $content = '<p id="first">One</p><p><a name="second">Two</a></p><p id="first">Again</p>';
        $page = $this->createPage('Anchors with extension', 0, \Page::class, ['Content' => $content]);
        $this->actAs('editor');
        $response = $this->send('GET', $this->anchorsUrl($page), null, 'anchor-list');
        $this->assertStatus(200, $response);
        $this->assertSame(['items' => ['first', 'second', 'extra']], $this->decode($response));
        $this->assertStringContainsString('private', $response->getHeader('Cache-Control'));
    }

    public function testAnchorsFollowThePagesAccessRulesAndTheStageOfTheRequest(): void
    {
        $secret = $this->createPage('Secret', 0, \Page::class, ['CanViewType' => 'OnlyTheseUsers', 'Content' => '<p id="secret">x</p>']);
        $readable = $this->createPage('Readable', 0, \Page::class, ['CanEditType' => 'OnlyTheseUsers', 'Content' => '<p id="readable">x</p>']);
        $staged = $this->createPublishedPage('Staged', 0, ['Content' => '<p id="live-one">x</p>']);
        $draft = $this->storedDraft($staged->ID);
        $draft->Content = '<p id="draft-one">x</p>';
        $draft->write();
        $empty = $this->createPage('Empty');
        $this->actAs('editor');
        $this->assertSingleError(404, 'not_found', $this->send('GET', $this->anchorsUrl($secret), null, 'anchor-list'));
        $this->assertSingleError(404, 'not_found', $this->send('GET', $this->anchorsUrl(999999), null, 'anchor-list'));
        $response = $this->send('GET', $this->anchorsUrl($readable), null, 'anchor-list');
        $this->assertStatus(200, $response);
        $this->assertSame(['items' => ['readable']], $this->decode($response));
        $response = $this->send('GET', $this->anchorsUrl($staged), null, 'anchor-list');
        $this->assertStatus(200, $response);
        $this->assertSame(['items' => ['draft-one']], $this->decode($response));
        $response = $this->send('GET', $this->anchorsUrl($staged, '?stage=Live'), null, 'anchor-list');
        $this->assertStatus(200, $response);
        $this->assertSame(['items' => ['live-one']], $this->decode($response));
        $response = $this->send('GET', $this->anchorsUrl($empty), null, 'anchor-list');
        $this->assertStatus(200, $response);
        $this->assertSame(['items' => []], $this->decode($response));
        $this->actAs('no-permissions');
        $this->assertSingleError(404, 'not_found', $this->send('GET', $this->anchorsUrl($readable), null, 'anchor-list'));
        $this->actAs('anonymous');
        $this->assertSingleError(401, 'unauthenticated', $this->send('GET', $this->anchorsUrl($readable), null, 'anchor-list'));
    }
}
