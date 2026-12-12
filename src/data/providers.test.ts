// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// Regression tests for the result-page description sentence. Run with `npm test`.

import test from 'node:test';
import assert from 'node:assert/strict';
import {flagSentence, isAuthoritative, providers, stateOf, summarize, summarizeResults} from './providers.ts';

const total = providers.length;

// The reported case: Phishunt.io says phishing, Validin (authoritative) says newly registered,
// so the proxy's primary is "phishing" and the record clears the publication gate. Only one
// provider said phishing, so the page must not claim two did.
test('only the providers that returned the primary verdict are counted "as" it', () => {
    const results = {'phishunt-io': ['phishing'], validin: ['newly_registered'], quad9: ['allowed']};
    const sentence = flagSentence(results, 'phishing', 'example.com');
    assert.doesNotMatch(sentence, /^2 of \d+ security providers flagged example\.com as phishing/);
    assert.equal(sentence, `2 of ${total} security providers flagged example.com, 1 of them as phishing.`);
});

test('every flag matches the primary verdict', () => {
    const results = {openphish: ['phishing'], 'sinking-yachts': ['phishing'], quad9: ['allowed']};
    assert.equal(flagSentence(results, 'phishing', 'example.com'),
        `2 of ${total} security providers flagged example.com as phishing.`);
});

test('a provider listing several results is judged by its first (most severe) one', () => {
    const results = {validin: ['malicious', 'newly_registered'], cloudflare: ['phishing']};
    assert.equal(flagSentence(results, 'phishing', 'example.com'),
        `2 of ${total} security providers flagged example.com, 1 of them as phishing.`);
});

test('primary from a provider this site does not list: no "as" clause', () => {
    const results = {openphish: ['malicious'], 'red-flag-domains': ['suspicious'], 'unknown-provider': ['phishing']};
    assert.equal(flagSentence(results, 'phishing', 'example.com'),
        `2 of ${total} security providers flagged example.com.`);
});

// The proxy runs more providers than this site lists, and the feed's total counts all of them.
// Both numbers must come from the listed providers, the same ones the page shows as cards.
test('a flag from a provider this site does not list counts toward neither number', () => {
    const results = {openphish: ['phishing'], 'unlisted-feed': ['phishing'], 'unknown-provider': ['malicious']};
    assert.equal(flagSentence(results, 'phishing', 'example.com'),
        `1 of ${total} security providers flagged example.com as phishing.`);
});

test('unknown or inherited primary: no "as" clause, no "flagged as flagged"', () => {
    const results = {openphish: ['malicious']};
    assert.equal(flagSentence(results, 'constructor', 'example.com'),
        `1 of ${total} security providers flagged example.com.`);
    assert.equal(flagSentence(results, 'bogus', 'example.com'),
        `1 of ${total} security providers flagged example.com.`);
});

test('missing or malformed results count nothing', () => {
    assert.equal(flagSentence(null, 'phishing', 'example.com'),
        `0 of ${total} security providers flagged example.com.`);
    assert.equal(flagSentence({openphish: 'phishing' as unknown as string[]}, 'phishing', 'example.com'),
        `0 of ${total} security providers flagged example.com.`);
});

test('a provider state is its first known result, otherwise failed', () => {
    assert.equal(stateOf({quad9: ['allowed', 'phishing']}, 'quad9'), 'allowed');
    assert.equal(stateOf({quad9: ['constructor']}, 'quad9'), 'failed');
    assert.equal(stateOf({quad9: []}, 'quad9'), 'failed');
    assert.equal(stateOf({}, 'quad9'), 'failed');
    assert.equal(stateOf(null, 'quad9'), 'failed');
    assert.equal(stateOf(undefined, 'quad9'), 'failed');
});

test('authoritative providers are matched by normalized name', () => {
    assert.equal(isAuthoritative('Artists Against 419'), true);
    assert.equal(isAuthoritative('artists-against-419'), true);
    assert.equal(isAuthoritative('Phishunt.io'), false);
});

test('the summary weighs who flagged the URL and how many answered', () => {
    const unsafe = {label: 'Unsafe', tone: 'danger'};
    const caution = {label: 'Caution', tone: 'warn'};

    assert.deepEqual(summarize([], 0), {label: 'Unavailable', tone: 'muted', text: 'No providers could check this URL'});
    assert.deepEqual(summarize([], 3), {label: 'Safe', tone: 'safe', text: 'No providers flagged this URL'});
    assert.deepEqual(summarize([]), {label: 'Safe', tone: 'safe', text: 'No providers flagged this URL'});
    assert.deepEqual(summarize([{name: 'Phishunt.io', state: 'phishing'}], 1), {...caution, text: '1 provider flagged this URL'});
    assert.deepEqual(summarize([{name: 'OpenPhish', state: 'phishing'}], 1), {...unsafe, text: '1 provider flagged this URL'});
    assert.deepEqual(summarize([{name: 'AlphaMountain', state: 'suspicious'}], 1), {...caution, text: '1 provider flagged this URL'});
    assert.deepEqual(summarize([{name: 'AlphaMountain', state: 'malicious'}], 1), {...unsafe, text: '1 provider flagged this URL'});
    assert.deepEqual(summarize([{name: 'AlphaMountain', state: 'bogus'}], 1), {...unsafe, text: '1 provider flagged this URL'});
    assert.deepEqual(summarize([{name: 'Phishunt.io', state: 'phishing'}, {name: 'Quad9', state: 'malicious'}], 2),
        {...unsafe, text: '2 providers flagged this URL'});
});

test('a stored record is summarized from its listed providers', () => {
    assert.deepEqual(summarizeResults({openphish: ['phishing'], quad9: ['allowed'], 'unlisted-feed': ['phishing']}),
        {label: 'Unsafe', tone: 'danger', text: '1 provider flagged this URL'});
    assert.deepEqual(summarizeResults({alphamountain: ['newly_registered']}),
        {label: 'Caution', tone: 'warn', text: '1 provider flagged this URL'});
    assert.deepEqual(summarizeResults({quad9: ['allowed']}),
        {label: 'Safe', tone: 'safe', text: 'No providers flagged this URL'});
    assert.deepEqual(summarizeResults({quad9: ['failed']}),
        {label: 'Unavailable', tone: 'muted', text: 'No providers could check this URL'});
    assert.deepEqual(summarizeResults(null),
        {label: 'Unavailable', tone: 'muted', text: 'No providers could check this URL'});
});
