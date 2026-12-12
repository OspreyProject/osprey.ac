// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareSvg} from './svg.ts';

test('strips scripts, foreign objects, event handlers, and javascript links', () => {
    const svg = '<svg onload="alert(1)"><script>alert(2)</script><SCRIPT type="x">y</SCRIPT>'
        + '<foreignObject><div>html</div></foreignObject>'
        + '<a href="javascript:alert(3)" xlink:href=" javascript:void(0)"><rect onclick=\'x()\' onmouseover=go /></a></svg>';

    // Removed links leave the spaces that separated them
    assert.equal(prepareSvg(svg, 'p'), '<svg><a  ><rect /></a></svg>');
});

test('prefixes ids and the references to them', () => {
    assert.equal(
        prepareSvg('<linearGradient id="g1"/><path fill="url(#g1)" stroke="url(#g2)"/>', 'chrome'),
        '<linearGradient id="chrome-g1"/><path fill="url(#chrome-g1)" stroke="url(#chrome-g2)"/>',
    );
});

test('turns style declarations into presentation attributes', () => {
    assert.equal(
        prepareSvg('<path style="fill: #fff ; stroke-width:2;;  opacity : 0.5 "/>', 'p'),
        '<path fill="#fff" stroke-width="2" opacity="0.5"/>',
    );
    assert.equal(prepareSvg('<path style=""/>', 'p'), '<path />');
});

test('the browser logos come out free of scripting and with prefixed ids', () => {
    for (const name of ['chrome', 'firefox', 'edge']) {
        const svg = fs.readFileSync(new URL(`../assets/${name}.svg`, import.meta.url), 'utf8');
        const prepared = prepareSvg(svg, name);

        assert.doesNotMatch(prepared, /<script|\son\w+=|javascript:|style="/i);

        for (const [, id] of prepared.matchAll(/id="([^"]+)"/g)) {
            assert.ok(id.startsWith(`${name}-`), id);
        }
    }
});
