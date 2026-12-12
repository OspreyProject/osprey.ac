// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import test from 'node:test';
import assert from 'node:assert/strict';
import {initLightbox, initMarquee} from './home.ts';
import {click, createWindow, settle, type TestWindow} from '../test/dom.ts';

// The marquee markup index.astro renders: one logo set, each partner in a light and a dark variant
const marqueeMarkup = (images = '') => `
    <div class="marquee">
        <div class="marquee-track" data-marquee>
            <ul class="marquee-set" data-marquee-set>
                <li class="marquee-item">
                    <img class="logo-light" loading="lazy" alt="A"/><img class="logo-dark" loading="lazy" alt="A"/>
                </li>
                <li class="marquee-item">
                    <img class="logo-light" loading="lazy" alt="B"/><img class="logo-dark" loading="lazy" alt="B"/>
                </li>
                ${images}
            </ul>
        </div>
    </div>`;

interface Layout {
    setWidth: number;
    innerWidth: number;
    reducedMotion?: boolean;
}

// jsdom does no layout, so the test gives each logo set a width and the track a scroll width
// equal to the sets it holds, and records what ResizeObserver and the timers are given.
const setUpMarquee = (layout: Layout, theme = 'dark') => {
    const window = createWindow(marqueeMarkup());
    const document = window.document;
    const track = document.querySelector<HTMLElement>('[data-marquee]')!;
    const observed: Element[] = [];
    const resizeCallbacks: (() => void)[] = [];
    const timers = new Map<number, () => void>();
    let nextTimer = 1;

    document.documentElement.setAttribute('data-theme', theme);
    Object.defineProperty(window, 'innerWidth', {value: layout.innerWidth, configurable: true});
    window.matchMedia = ((query: string) => ({matches: !!layout.reducedMotion && query === '(prefers-reduced-motion: reduce)'})) as
        unknown as typeof window.matchMedia;

    window.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
        return {width: this.hasAttribute('data-marquee-set') ? layout.setWidth : 0} as DOMRect;
    };

    Object.defineProperty(track, 'scrollWidth', {
        get: () => track.querySelectorAll('[data-marquee-set]').length * layout.setWidth,
    });

    window.ResizeObserver = class {
        constructor(callback: () => void) {
            resizeCallbacks.push(callback);
        }

        observe(target: Element) {
            observed.push(target);
        }
    } as unknown as typeof window.ResizeObserver;

    window.setTimeout = ((callback: () => void) => {
        timers.set(nextTimer, callback);
        return nextTimer++;
    }) as typeof window.setTimeout;

    window.clearTimeout = ((id: number) => {
        timers.delete(id);
    }) as typeof window.clearTimeout;

    const runTimers = () => {
        const pending = [...timers.values()];
        timers.clear();
        pending.forEach(callback => callback());
    };

    initMarquee(window);

    return {window, track, observed, resizeCallbacks, timers, runTimers};
};

const sets = (track: HTMLElement) => track.querySelectorAll('[data-marquee-set]').length;
const clones = (track: HTMLElement) => track.querySelectorAll('[data-marquee-clone]');
const eager = (track: HTMLElement, selector: string) =>
    Array.from(track.querySelectorAll<HTMLImageElement>(selector)).every(img => img.loading === 'eager');
const lazy = (track: HTMLElement, selector: string) =>
    Array.from(track.querySelectorAll<HTMLImageElement>(selector)).every(img => img.loading === 'lazy');

test('clones the logo set until the track can scroll past the viewport, and sets the timing', () => {
    const {track} = setUpMarquee({setWidth: 400, innerWidth: 1000});

    // 1000 + 2 * 400 = 1800 px of track needs 5 sets of 400 px
    assert.equal(sets(track), 5);
    assert.ok(Array.from(clones(track)).every(clone => clone.getAttribute('aria-hidden') === 'true'));
    assert.equal(track.style.getPropertyValue('--set-width'), '400px');
    assert.equal(track.style.getPropertyValue('--marquee-duration'), '16s');
});

test('stops cloning after 50 rounds', () => {
    const {track} = setUpMarquee({setWidth: 1, innerWidth: 100_000});
    assert.equal(sets(track), 51);
});

test('loads only the logo variant the current theme shows, then follows theme changes', async () => {
    const dark = setUpMarquee({setWidth: 400, innerWidth: 1000}, 'dark');
    assert.ok(eager(dark.track, '.logo-dark'), 'dark logos, clones included, load eagerly');
    assert.ok(lazy(dark.track, '.logo-light'), 'light logos stay lazy');

    dark.window.document.documentElement.setAttribute('data-theme', 'light');
    await settle();
    assert.ok(eager(dark.track, '.logo-light'));

    const light = setUpMarquee({setWidth: 400, innerWidth: 1000}, 'light');
    assert.ok(eager(light.track, '.logo-light'));
    assert.ok(lazy(light.track, '.logo-dark'));
});

test('with reduced motion, loads the shown logos but never animates', () => {
    const {track, observed, timers} = setUpMarquee({setWidth: 400, innerWidth: 1000, reducedMotion: true});

    assert.ok(eager(track, '.logo-dark'));
    assert.equal(sets(track), 1);
    assert.equal(track.style.getPropertyValue('--marquee-duration'), '');
    assert.equal(observed.length, 0);
    assert.equal(timers.size, 0);
});

test('a set with no width yet is left alone until a later setup', () => {
    const layout = {setWidth: 0, innerWidth: 1000};
    const {track, resizeCallbacks, runTimers} = setUpMarquee(layout);

    assert.equal(sets(track), 1);
    assert.equal(track.style.getPropertyValue('--set-width'), '');

    layout.setWidth = 400;
    resizeCallbacks[0]();
    runTimers();
    assert.equal(sets(track), 5);
});

test('reruns setup, debounced, on resize, window load, and theme changes', async () => {
    const {window, track, observed, resizeCallbacks, timers, runTimers} = setUpMarquee({setWidth: 400, innerWidth: 1000});
    assert.equal(observed[0], track.parentElement);

    resizeCallbacks[0]();
    window.dispatchEvent(new window.Event('load'));
    assert.equal(timers.size, 1, 'repeated triggers collapse into one pending setup');

    Object.defineProperty(window, 'innerWidth', {value: 2000});
    runTimers();
    // 2000 + 2 * 400 = 2800 px needs 7 sets, rebuilt from the original set rather than stacked
    assert.equal(sets(track), 7);

    window.document.documentElement.setAttribute('data-theme', 'light');
    await settle();
    assert.equal(timers.size, 1);
    runTimers();
    assert.ok(eager(track, '.logo-light'));
});

test('images still loading rerun setup once each when they load or fail', () => {
    const window = createWindow(marqueeMarkup('<li><img id="slow" alt=""/></li><li><img id="broken" alt=""/></li>'));
    const track = window.document.querySelector<HTMLElement>('[data-marquee]')!;
    const slow = window.document.getElementById('slow') as HTMLImageElement;
    const broken = window.document.getElementById('broken') as HTMLImageElement;
    let setups = 0;

    Object.defineProperty(slow, 'complete', {value: false});
    Object.defineProperty(broken, 'complete', {value: false});
    window.matchMedia = (() => ({matches: false})) as unknown as typeof window.matchMedia;
    window.ResizeObserver = class {
        observe() {}
    } as unknown as typeof window.ResizeObserver;
    window.setTimeout = ((callback: () => void) => {
        setups++;
        callback();
        return setups;
    }) as typeof window.setTimeout;

    initMarquee(window);

    slow.dispatchEvent(new window.Event('load'));
    slow.dispatchEvent(new window.Event('load'));
    broken.dispatchEvent(new window.Event('error'));
    assert.equal(setups, 2);
    assert.ok(track);
});

test('does nothing on a page without the marquee', () => {
    const window = createWindow('<p>No marquee</p>');
    assert.doesNotThrow(() => initMarquee(window));
});

// The lightbox markup index.astro renders, with two screenshot triggers
const lightboxMarkup = `
    <button class="shot-trigger" id="with-alt" data-full="/shots/full-a.png"><img alt="Settings page"/></button>
    <button class="shot-trigger" id="no-img" data-full="/shots/full-b.png">Open</button>
    <button class="shot-trigger" id="no-full"><img alt="Nothing"/></button>
    <dialog id="lightbox"><img id="lightbox-img" src="" alt=""/></dialog>`;

const setUpLightbox = () => {
    const window = createWindow(lightboxMarkup);
    const dialog = window.document.getElementById('lightbox') as HTMLDialogElement;
    const img = window.document.getElementById('lightbox-img') as HTMLImageElement;

    // jsdom does not implement modal dialogs
    dialog.showModal = function () {
        this.setAttribute('open', '');
    };
    dialog.close = function () {
        this.removeAttribute('open');
        this.dispatchEvent(new window.Event('close'));
    };

    initLightbox(window);
    return {window, dialog, img};
};

test('a screenshot opens full size in the dialog with its description', () => {
    const {window, dialog, img} = setUpLightbox();

    click(window, window.document.querySelector('#with-alt img')!);
    assert.equal(dialog.open, true);
    assert.equal(img.getAttribute('src'), '/shots/full-a.png');
    assert.equal(img.alt, 'Settings page');
});

test('a trigger without an image opens with an empty description; one without a full image does nothing', () => {
    const {window, dialog, img} = setUpLightbox();

    click(window, window.document.getElementById('no-full')!);
    assert.equal(dialog.open, false);

    click(window, window.document.getElementById('no-img')!);
    assert.equal(dialog.open, true);
    assert.equal(img.alt, '');
});

test('clicking outside the image closes the dialog and clears it; clicking the image does not', () => {
    const {window, dialog, img} = setUpLightbox();
    click(window, window.document.getElementById('with-alt')!);

    click(window, img);
    assert.equal(dialog.open, true);

    click(window, dialog);
    assert.equal(dialog.open, false);
    assert.equal(img.getAttribute('src'), '');
});

test('the lightbox does nothing on a page without the dialog', () => {
    for (const body of ['', '<dialog id="lightbox"></dialog>']) {
        const window: TestWindow = createWindow(body);
        assert.doesNotThrow(() => initLightbox(window));
    }
});
