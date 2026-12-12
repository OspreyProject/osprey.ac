// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import type {BrowserWindow} from './inline';

type GtagWindow = BrowserWindow & {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
};

// The scripts Base.astro runs in every page's head. Each is inlined with inlineScript(), so each must
// stay self-contained.

// Applies the saved or preferred color theme before first paint and handles the theme toggle.
export function initTheme(window: BrowserWindow): void {
    const document = window.document;
    const el = document.documentElement;
    let saved = null;

    try {
        saved = window.localStorage.getItem('theme');
    } catch {
        // ignored
    }

    const theme = saved === 'light' || saved === 'dark'
        ? saved
        : (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');

    el.setAttribute('data-theme', theme);

    document.addEventListener('click', function (e) {
        if (!(e.target as Element).closest('.theme-toggle')) {
            return;
        }

        const next = el.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
        el.setAttribute('data-theme', next);

        try {
            window.localStorage.setItem('theme', next);
        } catch {
            // ignored
        }
    });
}

// Google tag (gtag.js), loaded lazily on the first interaction or when the browser is idle, to keep it
// off the critical path. window.gtag stays global, as the standard snippet leaves it.
export function initGtag(window: BrowserWindow): void {
    const document = window.document;
    const gtagWindow = window as GtagWindow;
    gtagWindow.dataLayer = gtagWindow.dataLayer || [];

    // gtag.js reads the Arguments object itself, so this must push arguments, not the args array
    function gtag(..._args: unknown[]): void {
        (gtagWindow.dataLayer as unknown[]).push(arguments);
    }

    gtagWindow.gtag = gtag;
    gtag('js', new Date());
    gtag('config', 'G-SF2K7JR45G');

    let gtagLoaded = false;

    function loadGtag(): void {
        if (gtagLoaded) {
            return;
        }

        gtagLoaded = true;

        const script = document.createElement('script');
        script.async = true;
        script.src = 'https://www.googletagmanager.com/gtag/js?id=G-SF2K7JR45G';
        document.head.appendChild(script);
    }

    const triggers = ['scroll', 'pointerdown', 'keydown', 'touchstart'];

    triggers.forEach(event =>
        window.addEventListener(event, loadGtag, {once: true, passive: true})
    );

    if ('requestIdleCallback' in window) {
        window.requestIdleCallback(loadGtag, {timeout: 6000});
    } else {
        (window as BrowserWindow).setTimeout(loadGtag, 4000);
    }
}

// Marks the visitor's browser family on the root element, so the matching install button stands out.
export function initBrowser(window: BrowserWindow): void {
    const ua = window.navigator.userAgent;
    let id = 'chrome';

    if (/firefox|fxios/i.test(ua)) {
        id = 'firefox';
    } else if (/edg\//i.test(ua)) {
        id = 'edge';
    }

    window.document.documentElement.setAttribute('data-browser', id);
}
