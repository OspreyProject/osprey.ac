// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import type {BrowserWindow} from './inline';

// The home page's partner logo marquee: loads the logo variant the current theme shows, then clones
// the logo set until it can scroll seamlessly, and redoes that whenever sizes or the theme change.
export function initMarquee(window: BrowserWindow): void {
    const document = window.document;
    const track = document.querySelector<HTMLElement>('[data-marquee]');

    // If the track doesn't exist, don't try to run the marquee animation
    if (!track) {
        return;
    }

    // Both logo variants are lazy so the hidden one is never fetched; the shown one is switched to
    // eager because the track clips horizontally, and lazy images outside the clip wait until they
    // scroll into it
    const loadShownLogos = () => {
        const shown = document.documentElement.getAttribute('data-theme') === 'light' ? '.logo-light' : '.logo-dark';
        track.querySelectorAll<HTMLImageElement>(shown).forEach(img => {
            img.loading = 'eager';
        });
    };

    loadShownLogos();

    new window.MutationObserver(loadShownLogos).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
    });

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // If the user prefers reduced motion, don't want to run the marquee animation at all
    if (prefersReduced) {
        return;
    }

    const speed = 25; // pixels per second

    const original = Array.from(track.querySelectorAll('[data-marquee-set]'))
        .map(el => el.cloneNode(true) as HTMLElement);

    const setWidthOf = (nodes: HTMLElement[]) =>
        nodes.reduce((sum, el) => sum + el.getBoundingClientRect().width, 0);

    const setup = () => {
        // Remove any existing clones before recalculating
        track.querySelectorAll('[data-marquee-clone]').forEach(n => n.remove());

        const setWidth = setWidthOf(
            Array.from(
                track.querySelectorAll('[data-marquee-set]:not([data-marquee-clone])'),
            ) as HTMLElement[],
        );

        // If the set width is 0, we can't calculate a duration, so just return early
        if (setWidth === 0) {
            return;
        }

        const target = window.innerWidth + setWidth * 2;
        let guard = 0;

        // Keep cloning the set until the track is wide enough to fill the screen and allow for a smooth scroll
        while (track.scrollWidth < target && guard < 50) {
            for (const el of original) {
                const clone = el.cloneNode(true) as HTMLElement;
                clone.setAttribute('data-marquee-clone', '');
                clone.setAttribute('aria-hidden', 'true');
                track.appendChild(clone);
            }

            guard += 1;
        }

        loadShownLogos();

        track.style.setProperty('--set-width', `${setWidth}px`);
        track.style.setProperty('--marquee-duration', `${setWidth / speed}s`);
    };

    let rerunTimer: number | undefined;

    const scheduleSetup = () => {
        window.clearTimeout(rerunTimer);
        rerunTimer = window.setTimeout(setup, 200);
    };

    // Run setup once immediately
    setup();

    // Schedule setup to run again when images load
    track.querySelectorAll('img').forEach(img => {
        if (img.complete) {
            return;
        }

        img.addEventListener('load', scheduleSetup, {once: true});
        img.addEventListener('error', scheduleSetup, {once: true});
    });

    // Schedule setup to run again when the window loads
    window.addEventListener('load', scheduleSetup);

    // Schedule setup to run again when the track's size changes (the track always sits in the page)
    new window.ResizeObserver(scheduleSetup).observe(track.parentElement as HTMLElement);

    // Schedule setup to run again when the theme changes
    new window.MutationObserver(scheduleSetup).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme'],
    });
}

// The home page's screenshot lightbox: a screenshot trigger opens its full-size image in a dialog.
export function initLightbox(window: BrowserWindow): void {
    const document = window.document;
    const dialog = document.getElementById('lightbox') as HTMLDialogElement | null;
    const dialogImg = document.getElementById('lightbox-img') as HTMLImageElement | null;

    if (!dialog || !dialogImg) {
        return;
    }

    // Add click event listeners to all shot triggers to open the lightbox dialog
    document.querySelectorAll<HTMLButtonElement>('.shot-trigger').forEach(trigger => {
        trigger.addEventListener('click', () => {
            const full = trigger.dataset.full;

            // If the full image URL is not set, don't try to open the dialog
            if (!full) {
                return;
            }

            // Set the dialog image's src and alt attributes, then show the dialog
            dialogImg.src = full;
            dialogImg.alt = trigger.querySelector('img')?.alt ?? '';
            dialog.showModal();
        });
    });

    // Add a click event listener to the dialog to close it when clicking outside the image
    dialog.addEventListener('click', event => {
        if (event.target !== dialogImg) {
            dialog.close();
        }
    });

    // Clear the image when the dialog closes (clicking outside it or pressing Escape)
    dialog.addEventListener('close', () => {
        dialogImg.src = '';
    });
}
