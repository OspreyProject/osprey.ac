// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import test from 'node:test';
import assert from 'node:assert/strict';
import type {SitemapItem} from '@astrojs/sitemap';
import {prioritize} from './sitemap-priority.ts';

const rank = (url: string) => {
    const item = prioritize({url} as SitemapItem);
    return [item.priority, item.changefreq];
};

test('ranks the home page, landing pages, funnel pages, result pages, and the rest', () => {
    assert.deepEqual(rank('https://osprey.ac/'), [1.0, 'weekly']);
    assert.deepEqual(rank('https://osprey.ac/download/'), [0.9, 'weekly']);
    assert.deepEqual(rank('https://osprey.ac/check/'), [0.9, 'weekly']);
    assert.deepEqual(rank('https://osprey.ac/pricing/'), [0.9, 'weekly']);
    assert.deepEqual(rank('https://osprey.ac/deployment/'), [0.6, 'monthly']);
    assert.deepEqual(rank('https://osprey.ac/giving/'), [0.6, 'monthly']);
    assert.deepEqual(rank('https://osprey.ac/check/example.com/'), [0.4, 'daily']);
    assert.deepEqual(rank('https://osprey.ac/privacy/'), [0.3, 'yearly']);
});
