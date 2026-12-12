// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import test from 'node:test';
import assert from 'node:assert/strict';
import {initHeader} from './header.ts';
import {click, createWindow, runInline, type TestWindow} from '../test/dom.ts';

// The parts of Header.astro's markup the script uses (fragment links, since jsdom cannot navigate)
const markup = `
    <header class="site-header">
        <a class="brand" href="#home">Osprey</a>
        <button type="button" id="nav-toggle" aria-expanded="false">Menu</button>
        <nav id="site-nav"><span class="label">Pages</span><a href="#download">Download</a></nav>
    </header>
    <main><p id="outside">Page</p></main>`;

const setUp = (): [TestWindow, () => boolean, () => string | null] => {
    const window = createWindow(markup);
    initHeader(window);
    const header = window.document.querySelector('.site-header')!;
    const toggle = window.document.getElementById('nav-toggle')!;
    return [window, () => header.classList.contains('open'), () => toggle.getAttribute('aria-expanded')];
};

const press = (window: TestWindow, key: string) =>
    window.document.dispatchEvent(new window.KeyboardEvent('keydown', {key, bubbles: true}));

test('the toggle opens and closes the menu and reports its state', () => {
    const [window, isOpen, expanded] = setUp();
    const toggle = window.document.getElementById('nav-toggle')!;

    click(window, toggle);
    assert.equal(isOpen(), true);
    assert.equal(expanded(), 'true');

    click(window, toggle);
    assert.equal(isOpen(), false);
    assert.equal(expanded(), 'false');
});

test('choosing a link closes the menu, other clicks in the menu do not', () => {
    const [window, isOpen] = setUp();
    click(window, window.document.getElementById('nav-toggle')!);

    click(window, window.document.querySelector('#site-nav .label')!);
    assert.equal(isOpen(), true);

    click(window, window.document.querySelector('#site-nav a')!);
    assert.equal(isOpen(), false);
});

test('a click outside the header closes an open menu and leaves a closed one alone', () => {
    const [window, isOpen, expanded] = setUp();
    const outside = window.document.getElementById('outside')!;

    click(window, outside);
    assert.equal(isOpen(), false);
    assert.equal(expanded(), 'false');

    click(window, window.document.getElementById('nav-toggle')!);
    click(window, window.document.querySelector('.brand')!);
    assert.equal(isOpen(), true, 'a click inside the header keeps it open');

    click(window, outside);
    assert.equal(isOpen(), false);
});

test('Escape closes the menu, other keys do not', () => {
    const [window, isOpen] = setUp();
    click(window, window.document.getElementById('nav-toggle')!);

    press(window, 'Enter');
    assert.equal(isOpen(), true);

    press(window, 'Escape');
    assert.equal(isOpen(), false);
});

test('does nothing on a page without the header markup', () => {
    for (const body of ['', '<header class="site-header"></header>',
        '<header class="site-header"><button id="nav-toggle"></button></header>',
        '<button id="nav-toggle"></button><nav id="site-nav"></nav>']) {
        const window = createWindow(body);
        assert.doesNotThrow(() => initHeader(window));
    }
});

test('works when inlined into a page', () => {
    const window = createWindow(markup);
    runInline(window, initHeader);
    click(window, window.document.getElementById('nav-toggle')!);
    assert.equal(window.document.querySelector('.site-header')!.classList.contains('open'), true);
});
