// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import test from 'node:test';
import assert from 'node:assert/strict';
import {initBrowser, initGtag, initTheme} from './base.ts';
import {click, createWindow, runInline, type TestWindow} from '../test/dom.ts';

const theme = (window: TestWindow) => window.document.documentElement.getAttribute('data-theme');

const prefersLight = (window: TestWindow, light: boolean) => {
    window.matchMedia = ((query: string) => ({matches: light && query === '(prefers-color-scheme: light)'})) as
        unknown as typeof window.matchMedia;
};

const brokenStorage = (window: TestWindow) => {
    Object.defineProperty(window, 'localStorage', {
        get() {
            throw new Error('storage disabled');
        },
    });
};

test('a saved theme wins over the system preference', () => {
    for (const saved of ['light', 'dark']) {
        const window = createWindow('');
        prefersLight(window, saved === 'dark');
        window.localStorage.setItem('theme', saved);
        initTheme(window);
        assert.equal(theme(window), saved);
    }
});

test('without a valid saved theme, the system preference decides, defaulting to dark', () => {
    const light = createWindow('');
    light.localStorage.setItem('theme', 'purple');
    prefersLight(light, true);
    initTheme(light);
    assert.equal(theme(light), 'light');

    const dark = createWindow('');
    prefersLight(dark, false);
    initTheme(dark);
    assert.equal(theme(dark), 'dark');

    const noMatchMedia = createWindow('');
    (noMatchMedia as unknown as {matchMedia?: unknown}).matchMedia = undefined;
    initTheme(noMatchMedia);
    assert.equal(theme(noMatchMedia), 'dark');
});

test('the theme toggle switches and saves the theme; other clicks do nothing', () => {
    const window = createWindow('<button class="theme-toggle"><svg><path id="icon"/></svg></button><p id="other">x</p>');
    prefersLight(window, false);
    initTheme(window);

    click(window, window.document.getElementById('other')!);
    assert.equal(theme(window), 'dark');
    assert.equal(window.localStorage.getItem('theme'), null);

    click(window, window.document.getElementById('icon')!);
    assert.equal(theme(window), 'light');
    assert.equal(window.localStorage.getItem('theme'), 'light');

    click(window, window.document.querySelector('.theme-toggle')!);
    assert.equal(theme(window), 'dark');
    assert.equal(window.localStorage.getItem('theme'), 'dark');
});

test('blocked storage still applies and toggles the theme', () => {
    const window = createWindow('<button class="theme-toggle">Theme</button>');
    prefersLight(window, true);
    brokenStorage(window);
    initTheme(window);
    assert.equal(theme(window), 'light');

    click(window, window.document.querySelector('.theme-toggle')!);
    assert.equal(theme(window), 'dark');
});

test('the theme script works when inlined into a page', () => {
    const window = createWindow('');
    window.localStorage.setItem('theme', 'light');
    runInline(window, initTheme);
    assert.equal(theme(window), 'light');
});

const gtagScripts = (window: TestWindow) =>
    window.document.head.querySelectorAll('script[src^="https://www.googletagmanager.com/gtag/js"]');

test('gtag queues its setup commands as Arguments objects and stays global', () => {
    const window = createWindow('');
    initGtag(window);

    const dataLayer = window.dataLayer as IArguments[];
    assert.equal(dataLayer.length, 2);
    assert.equal(Object.prototype.toString.call(dataLayer[0]), '[object Arguments]');
    assert.equal(dataLayer[0][0], 'js');
    assert.ok(dataLayer[0][1] instanceof Date);
    assert.deepEqual(Array.from(dataLayer[1]), ['config', 'G-SF2K7JR45G']);

    (window.gtag as (...args: unknown[]) => void)('event', 'page_view');
    assert.deepEqual(Array.from(dataLayer[2]), ['event', 'page_view']);
});

test('gtag keeps commands queued before it ran', () => {
    const window = createWindow('');
    window.dataLayer = ['earlier'];
    initGtag(window);
    assert.equal((window.dataLayer as unknown[])[0], 'earlier');
    assert.equal((window.dataLayer as unknown[]).length, 3);
});

test('gtag.js loads once, on the first interaction', () => {
    const window = createWindow('');
    window.requestIdleCallback = (() => 0) as typeof window.requestIdleCallback;
    initGtag(window);
    assert.equal(gtagScripts(window).length, 0);

    window.dispatchEvent(new window.Event('scroll'));
    window.dispatchEvent(new window.Event('keydown'));
    assert.equal(gtagScripts(window).length, 1);
    assert.equal((gtagScripts(window)[0] as HTMLScriptElement).async, true);
});

test('gtag.js loads when the browser is idle, with a timeout', () => {
    const window = createWindow('');
    let idle: (() => void) | undefined;
    let options: IdleRequestOptions | undefined;

    window.requestIdleCallback = ((callback: () => void, opts?: IdleRequestOptions) => {
        idle = callback;
        options = opts;
        return 1;
    }) as typeof window.requestIdleCallback;

    initGtag(window);
    assert.deepEqual(options, {timeout: 6000});
    idle!();
    assert.equal(gtagScripts(window).length, 1);
});

test('without requestIdleCallback, gtag.js loads after four seconds', () => {
    const window = createWindow('');
    let delay: number | undefined;
    let timer: (() => void) | undefined;

    delete (window as unknown as {requestIdleCallback?: unknown}).requestIdleCallback;
    window.setTimeout = ((callback: () => void, ms: number) => {
        timer = callback;
        delay = ms;
        return 1;
    }) as typeof window.setTimeout;

    initGtag(window);
    assert.equal(delay, 4000);
    timer!();
    assert.equal(gtagScripts(window).length, 1);
});

test('the gtag script works when inlined into a page', () => {
    const window = createWindow('');
    runInline(window, initGtag);
    assert.equal((window.dataLayer as unknown[]).length, 2);
    assert.equal(typeof window.gtag, 'function');
});

const browserFor = (userAgent: string, inline = false) => {
    const window = createWindow('');
    Object.defineProperty(window.navigator, 'userAgent', {value: userAgent});

    if (inline) {
        runInline(window, initBrowser);
    } else {
        initBrowser(window);
    }
    return window.document.documentElement.getAttribute('data-browser');
};

test('marks the browser family from the user agent', () => {
    assert.equal(browserFor('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'), 'firefox');
    assert.equal(browserFor('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) FxiOS/140.0 Mobile/15E148'), 'firefox');
    assert.equal(browserFor('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0'), 'edge');
    assert.equal(browserFor('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/140.0 Safari/537.36'), 'chrome');
    assert.equal(browserFor('Mozilla/5.0 (Windows NT 10.0) Firefox/140.0', true), 'firefox');
});
