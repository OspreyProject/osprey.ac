// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
    corroborationScore, deriveDomain, flaggingNames, isCorroborated, isEligible, isValidTimestamp, loadScanPages,
    scanPageMeta, type ScanResult
} from './scan-pages.ts';
import {providers} from '../data/providers.ts';

const day = Date.UTC(2026, 11, 1);

const record = (overrides: Partial<ScanResult> = {}): ScanResult => ({
    url: 'https://example.com/',
    host: 'example.com',
    primary: 'phishing',
    flagged: 1,
    total: 20,
    results: {openphish: ['phishing']},
    firstScanned: day,
    lastScanned: day + 1000,
    ...overrides,
});

test('derives the registrable domain of a publishable URL', () => {
    assert.equal(deriveDomain('https://Example.COM/login?next=/'), 'example.com');
    assert.equal(deriveDomain('https://www.example.co.uk:8443/path'), 'example.co.uk');
    assert.equal(deriveDomain('https://osprey.ac@evil.com/'), 'evil.com');
    assert.equal(deriveDomain('https://xn--80ak6aa92e.com/'), 'xn--80ak6aa92e.com');
});

test('refuses URLs that cannot name one publishable domain', () => {
    for (const url of [
        'not a url',
        'http://example.com/', // DevSkim: ignore DS137138 (an http URL that must be refused)
        'https://login.example.com/',
        'https://someone.weebly.com/',
        'https://192.0.2.1/',
        'https://[2001:db8::1]/',
        'https://localhost/', // DevSkim: ignore DS162092 (a local host that must be refused)
        'https://com/',
        'https://exa_mple.com/',
    ]) {
        assert.equal(deriveDomain(url), null, url);
    }
});

test('accepts only epoch-millisecond numbers that Date can represent', () => {
    assert.equal(isValidTimestamp(day), true);
    assert.equal(isValidTimestamp(0), true);

    for (const value of [NaN, Infinity, 8.64e15 + 1, '1700000000000', null, undefined]) {
        assert.equal(isValidTimestamp(value), false, String(value));
    }
});

test('names the listed providers returning a blocking verdict', () => {
    assert.deepEqual(flaggingNames({
        openphish: ['phishing'], quad9: ['allowed'], validin: ['newly_registered'], 'unlisted-feed': ['phishing'],
    }), ['OpenPhish', 'Validin']);
});

test('publishes only corroborated hard verdicts', () => {
    assert.equal(isEligible(record()), true, 'one authoritative flag');
    assert.equal(isEligible(record({primary: 'malicious', results: {'phishunt-io': ['malicious'], quad9: ['suspicious']}})), true,
        'two flags of any kind');
    assert.equal(isEligible(record({primary: 'suspicious'})), false, 'a soft primary verdict');
    assert.equal(isEligible(record({results: {'phishunt-io': ['phishing']}})), false, 'one non-authoritative flag');

    assert.equal(isCorroborated(record({results: {}})), false);
    assert.equal(corroborationScore(record({results: {openphish: ['phishing'], validin: ['malicious'], quad9: ['phishing']}})), 203);
});

const feed = (body: unknown, init: ResponseInit = {}) => async () => new Response(JSON.stringify(body), init);

test('without feed settings, builds no pages and says why', async () => {
    const logs: string[] = [];

    for (const [url, token] of [[undefined, 'token'], ['https://feed.example/', undefined], ['', '']]) {
        assert.deepEqual(await loadScanPages(url, token, feed({results: []}), message => logs.push(message)), []);
    }
    assert.equal(logs.length, 3);
    assert.match(logs[0], /scan feed disabled/);
});

test('requests the feed with the token and a timeout', async () => {
    let request: [string, RequestInit | undefined] | undefined;
    const fetchFeed = (async (url: string, init?: RequestInit) => {
        request = [url, init];
        return new Response(JSON.stringify({results: []}));
    }) as typeof fetch;

    await loadScanPages('https://feed.example/', 'secret', fetchFeed, () => {});

    assert.equal(request![0], 'https://feed.example/');
    const headers = request![1]!.headers as Record<string, string>;
    assert.equal(headers.Authorization, 'Bearer secret');
    assert.equal(headers.Accept, 'application/json');
    assert.ok(request![1]!.signal instanceof AbortSignal);
});

test('a failed or unusable feed builds no pages and logs the reason', async () => {
    const cases: [typeof fetch, RegExp][] = [
        [(async () => new Response(`<html>\n  blocked  ${'x'.repeat(400)}`, {
            status: 403, headers: {server: 'cloudflare', 'cf-ray': 'abc-LAX'},
        })) as typeof fetch, /HTTP 403 server=cloudflare cf-ray=abc-LAX body=<html> blocked x+$/],
        [(async () => {
            throw new Error('connect ECONNREFUSED');
        }) as typeof fetch, /fetch failed: connect ECONNREFUSED/],
        [(async () => {
            throw 'aborted';
        }) as unknown as typeof fetch, /fetch failed: aborted/],
        [(async () => new Response('not json')) as typeof fetch, /fetch failed: /],
    ];

    for (const [fetchFeed, pattern] of cases) {
        const logs: string[] = [];
        assert.deepEqual(await loadScanPages('https://feed.example/', 'token', fetchFeed, message => logs.push(message)), []);
        assert.match(logs[0], pattern);
        assert.ok(logs[0].length < 400);
    }

    for (const body of [{}, {results: 'nope'}, null]) {
        const logs: string[] = [];
        assert.deepEqual(await loadScanPages('https://feed.example/', 'token', feed(body), message => logs.push(message)), []);
        assert.equal(logs[0], '[check] feed records=0 derived=0 pages=0');
    }
});

test('re-derives, gates, and de-duplicates every feed record', async () => {
    const records = [
        null,
        {url: 42},
        record({url: 'https://bad-time.com/', firstScanned: NaN}),
        record({url: 'https://bad-last.com/', lastScanned: 'soon' as unknown as number}),
        record({url: 'https://sub.example.org/'}),
        record({url: 'https://soft.com/', primary: 'suspicious'}),
        record({url: 'https://dup.com/', results: {'phishunt-io': ['phishing'], quad9: ['phishing']}, lastScanned: day + 5}),
        record({url: 'https://www.dup.com/', results: {openphish: ['phishing']}, lastScanned: day + 1}),
        record({url: 'https://dup.com/x', results: {openphish: ['phishing']}, lastScanned: day + 9}),
        record({url: 'https://dup.com/y', results: {openphish: ['phishing']}, lastScanned: day + 2}),
        record({url: 'https://dup.com/z', results: {'phishunt-io': ['phishing'], quad9: ['malicious']}, lastScanned: day + 20}),
        record({url: 'https://other.net/'}),
    ];
    const logs: string[] = [];
    const pages = await loadScanPages('https://feed.example/', 'token', feed({results: records}), message => logs.push(message));

    assert.deepEqual(pages.map(page => page.params.target), ['dup.com', 'other.net']);
    assert.equal(pages[0].props.domain, 'dup.com');
    assert.equal(pages[0].props.record.url, 'https://dup.com/x', 'the best-corroborated, then most recent, record wins');
    assert.ok(logs.includes('[check] soft.com ineligible: primary=suspicious authoritative=1/1 flags=1/2'));
    assert.equal(logs.at(-1), `[check] feed records=${records.length} derived=7 pages=2`);
});

test('describes a result page from its record', () => {
    const meta = scanPageMeta('example.com', record({firstScanned: day, lastScanned: day + 86400000}));

    assert.equal(meta.canonicalPath, '/check/example.com/');
    assert.equal(meta.scannedUrl, 'https://example.com/');
    assert.equal(meta.title, 'Website Safety Check: Is example.com safe?');
    assert.equal(meta.description,
        `1 of ${providers.length} security providers flagged example.com as phishing. `
        + 'See which vendors reported it and when it was last checked.');

    const [page, breadcrumb] = meta.schema['@graph'];
    assert.equal(page['@id'], 'https://osprey.ac/check/example.com/#page');
    assert.equal(page.datePublished, '2026-12-01T00:00:00.000Z');
    assert.equal(page.dateModified, '2026-12-02T00:00:00.000Z');
    assert.equal(breadcrumb['@type'], 'BreadcrumbList');
});
