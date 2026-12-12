// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import test from 'node:test';
import assert from 'node:assert/strict';
import {inlineScript} from './inline.ts';

test('wraps a function into a script that calls it with the page window', () => {
    function mark(window: Window) {
        window.document.title = 'marked';
    }

    const script = inlineScript(mark);
    // Type stripping leaves spaces where the parameter's type annotation was
    assert.match(script, /^\(function mark\(window\s*\) \{/);
    assert.match(script, /\}\)\(window\);$/);

    const page = {document: {title: ''}};
    new Function('window', script)(page);
    assert.equal(page.document.title, 'marked');
});
