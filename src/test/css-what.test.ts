// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// svgo (through Astro's optional SVG optimizer) parses selectors from SVG <style> elements with
// css-what. Versions before 8.1.0 overflow the call stack on deeply nested selectors and re-emit
// raw CSS delimiters (GHSA-2xp8-p559-r942, GHSA-9j36-46c5-8qff, GHSA-4x64-245j-54h4), and svgo
// still asks for ^7, so package.json overrides it. This checks the copy svgo actually resolves.

import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

const svgoRequire = createRequire(import.meta.resolve('svgo'));
const {parse, stringify} = await import(pathToFileURL(svgoRequire.resolve('css-what')).href) as typeof import('css-what');

const depth = 20000;

const isStackOverflow = (fn: () => unknown) => {
    try {
        fn();
        return false;
    } catch (error) {
        return error instanceof RangeError;
    }
};

test('deeply nested selectors do not overflow the parser call stack', () => {
    assert.equal(isStackOverflow(() => parse(':not('.repeat(depth) + 'a' + ')'.repeat(depth))), false);
});

test('deeply nested selector trees do not overflow the serializer call stack', () => {
    let tree = [[{type: 'tag', name: 'a', namespace: null}]] as ReturnType<typeof parse>;

    for (let i = 0; i < depth; i++) {
        tree = [[{type: 'pseudo', name: 'not', data: tree}]] as ReturnType<typeof parse>;
    }
    assert.equal(isStackOverflow(() => stringify(tree)), false);
});

test('raw CSS delimiters are never re-emitted from a selector', () => {
    let output = '';

    try {
        output = stringify(parse('a;b'));
    } catch {
        // Rejecting the selector is as safe as escaping it
    }
    assert.doesNotMatch(output, /(^|[^\\]);/);
});
