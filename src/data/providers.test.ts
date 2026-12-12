// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// Regression tests for the result-page description sentence. Run with `npm test`.

import test from 'node:test';
import assert from 'node:assert/strict';
import {flagSentence} from './providers.ts';

// The reported case: Phishunt.io says phishing, Validin (authoritative) says newly registered,
// so the proxy's primary is "phishing" and the record clears the publication gate. Only one
// provider said phishing, so the page must not claim two did.
test('only the providers that returned the primary verdict are counted "as" it', () => {
    const results = {'phishunt-io': ['phishing'], validin: ['newly_registered'], quad9: ['allowed']};
    const sentence = flagSentence(results, 'phishing', 19, 'example.com');
    assert.doesNotMatch(sentence, /^2 of 19 security providers flagged example\.com as phishing/);
    assert.equal(sentence, '2 of 19 security providers flagged example.com, 1 of them as phishing.');
});

test('every flag matches the primary verdict', () => {
    const results = {openphish: ['phishing'], urlhaus: ['phishing'], quad9: ['allowed']};
    assert.equal(flagSentence(results, 'phishing', 19, 'example.com'),
        '2 of 19 security providers flagged example.com as phishing.');
});

test('a provider listing several results is judged by its first (most severe) one', () => {
    const results = {validin: ['malicious', 'newly_registered'], cloudflare: ['phishing']};
    assert.equal(flagSentence(results, 'phishing', 19, 'example.com'),
        '2 of 19 security providers flagged example.com, 1 of them as phishing.');
});

test('primary from a provider this site does not list: no "as" clause', () => {
    const results = {openphish: ['malicious'], urlhaus: ['suspicious'], 'unknown-provider': ['phishing']};
    assert.equal(flagSentence(results, 'phishing', 20, 'example.com'),
        '2 of 20 security providers flagged example.com.');
});

test('unknown or inherited primary: no "as" clause, no "flagged as flagged"', () => {
    const results = {openphish: ['malicious']};
    assert.equal(flagSentence(results, 'constructor', 19, 'example.com'),
        '1 of 19 security providers flagged example.com.');
    assert.equal(flagSentence(results, 'bogus', 19, 'example.com'),
        '1 of 19 security providers flagged example.com.');
});

test('missing or malformed results count nothing', () => {
    assert.equal(flagSentence(null, 'phishing', 19, 'example.com'),
        '0 of 19 security providers flagged example.com.');
    assert.equal(flagSentence({openphish: 'phishing' as unknown as string[]}, 'phishing', 19, 'example.com'),
        '0 of 19 security providers flagged example.com.');
});
