// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import type {SitemapItem} from '@astrojs/sitemap';

// The primary landing pages we want ranked, alongside the home page.
const primaryPages = ['/download/', '/check/', '/pricing/'];

// Funnel and brand pages: worth ranking, below the primary landings. The deployment and
// config generator pages target the console's buying audience, and the giving page's
// lifetime total changes as donations accrue.
const secondaryPages = ['/deployment/', '/giving/'];

// The sitemap's serialize hook. The legal pages should be indexable but are not what we want
// ranked. The generated per-domain result pages under /check/<domain>/ are only ever built for
// hard-flagged domains, so they belong in the sitemap, but at a lower priority and a fresher
// cadence than the tool page itself.
export function prioritize(item: SitemapItem): SitemapItem {
    const isCheckSubpage = item.url.startsWith('https://osprey.ac/check/')
        && item.url !== 'https://osprey.ac/check/';

    if (item.url === 'https://osprey.ac/') {
        item.priority = 1.0;
        item.changefreq = 'weekly' as SitemapItem['changefreq'];
    } else if (isCheckSubpage) {
        item.priority = 0.4;
        item.changefreq = 'daily' as SitemapItem['changefreq'];
    } else if (primaryPages.some(page => item.url === 'https://osprey.ac' + page)) {
        item.priority = 0.9;
        item.changefreq = 'weekly' as SitemapItem['changefreq'];
    } else if (secondaryPages.some(page => item.url === 'https://osprey.ac' + page)) {
        item.priority = 0.6;
        item.changefreq = 'monthly' as SitemapItem['changefreq'];
    } else {
        item.priority = 0.3;
        item.changefreq = 'yearly' as SitemapItem['changefreq'];
    }
    return item;
}
