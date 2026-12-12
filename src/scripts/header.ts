// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// The mobile navigation toggle. Inlined into Header.astro with inlineScript(), so it must stay
// self-contained.
export function initHeader(window: Window): void {
    const document = window.document;
    const toggle = document.getElementById('nav-toggle');
    const header = document.querySelector('.site-header');
    const nav = document.getElementById('site-nav');

    if (!toggle || !header || !nav) {
        return;
    }

    function setOpen(open: boolean) {
        header!.classList.toggle('open', open);
        toggle!.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    toggle.addEventListener('click', function (event) {
        event.stopPropagation();
        setOpen(!header.classList.contains('open'));
    });

    nav.addEventListener('click', function (event) {
        if ((event.target as Element).closest('a')) {
            setOpen(false);
        }
    });

    document.addEventListener('click', function (event) {
        if (header.classList.contains('open') && !(event.target as Element).closest('.site-header')) {
            setOpen(false);
        }
    });

    document.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
            setOpen(false);
        }
    });
}
