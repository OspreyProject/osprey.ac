// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalUrl, jsonLd, siteSchema} from './seo.ts';

const site = new URL('https://osprey.ac');

test('the canonical URL is the explicit canonical path, else the served path', () => {
    assert.equal(canonicalUrl('/check/example.com/', '/check/whatever/', site).href, 'https://osprey.ac/check/example.com/');
    assert.equal(canonicalUrl(undefined, '/pricing/', site).href, 'https://osprey.ac/pricing/');
});

test('the site graph comes first, followed by the page graph nodes', () => {
    const page = {'@type': 'WebPage', '@id': 'https://osprey.ac/pricing/#page'};
    const schema = siteSchema({'@context': 'https://schema.org', '@graph': [page]});

    assert.equal(schema['@context'], 'https://schema.org');
    assert.deepEqual(schema['@graph'].map(node => (node as {'@type': string})['@type']), ['WebSite', 'Organization', 'WebPage']);
    assert.equal(schema['@graph'][2], page);
});

test('a page without a schema, or with one that has no graph, gets only the site graph', () => {
    assert.equal(siteSchema()['@graph'].length, 2);
    assert.equal(siteSchema({'@type': 'Thing'})['@graph'].length, 2);
});

test('JSON-LD output cannot close its script element', () => {
    const output = jsonLd({name: '</script><script>alert(1)</script>'});
    assert.ok(!output.includes('<'));
    assert.deepEqual(JSON.parse(output), {name: '</script><script>alert(1)</script>'});
});
