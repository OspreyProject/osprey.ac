// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {prepareSvg} from './svg.ts';

test('refuses any element, attribute, value, or markup outside the static drawing allowlist', () => {
    const cases: [string, RegExp][] = [
        ['<svg><script>alert(2)</script></svg>', /a <script> element/],
        ['<svg><SCRIPT>y</SCRIPT></svg>', /a <SCRIPT> element/],
        ['<svg><foreignObject><div>html</div></foreignObject></svg>', /a <foreignObject> element/],
        ['<svg onload="alert(1)"></svg>', /a onload attribute on <svg>/],
        ['<svg><rect xlink:href="#a"/></svg>', /a xlink:href attribute on <rect>/],
        ['<svg><g x="1"></g x="1"></svg>', /a x attribute on <g>/],
        ['<svg><rect fill=\'red\'/></svg>', /unparsed markup "fill='red'\/" in <rect>/],
        ['<svg><rect fill="red" hidden/></svg>', /unparsed markup "hidden\/" in <rect>/],
        ['<svg><rect fill="&#x75;rl(x)"/></svg>', /the value "&#x75;rl\(x\)" on <rect>/],
        ['<svg><!-- note --><rect/></svg>', /a <!--> element/],
        ['<?xml version="1.0"?><svg></svg>', /a <\?xml> element/],
        ['<svg>< rect/></svg>', /a <> element/],
        ['<svg><rect', /unparsed markup "<rect"/],
    ];

    for (const [svg, reason] of cases) {
        assert.throws(() => prepareSvg(svg, 'p'), {message: new RegExp('^Refusing to inline an SVG with ' + reason.source)}, svg);
    }
});

// What prepareSvg emits for a hostile SVG: its output, or nothing when it refuses the file
const emitted = (svg: string) => {
    try {
        return prepareSvg(svg, 'p');
    } catch {
        return '';
    }
};

// Anything in the output that could run script, navigate, or load another resource
const activeContent = /<\s*\/?\s*(script|foreignObject|iframe|object|embed|set|animate|a|image|use)\b|[\s/]on[a-z]+\s*=|href|url\(\s*(?!#)/i;

test('never emits active content from scripting that filtering cannot fully remove', () => {
    for (const svg of [
        // A tag rebuilt once its inner copy is removed (CodeQL js/incomplete-multi-character-sanitization)
        '<svg><scr<script></script>ipt>alert(1)</script></svg>',
        // An end tag with trailing whitespace (CodeQL js/bad-tag-filter)
        '<svg><script>alert(1)</script ></svg>',
        // Event handlers after a slash or with no quotes, and a handler rebuilt by removal
        '<svg/onload=alert(1)></svg>',
        '<svg><rect x="1"/onclick="alert(1)"/></svg>',
        '<svg><rect o onclick="a" nclick="alert(1)"/></svg>',
        // Links unquoted, entity-encoded, or set by animation, and elements that load other content
        '<svg><a href=javascript:alert(1)><rect/></a></svg>',
        '<svg><a href="&#106;avascript:alert(1)"><rect/></a></svg>',
        '<svg><set attributeName="href" to="javascript:alert(1)"/></svg>',
        '<svg><image href="https://tracker.example/pixel.png"/></svg>',
        '<svg><iframe src="https://example.com/"></iframe></svg>',
        '<svg><path fill="url(https://tracker.example/pixel.svg#a)"/></svg>',
        '<svg><path style="fill:url(https://tracker.example/pixel.svg#a)"/></svg>',
    ]) {
        assert.doesNotMatch(emitted(svg), activeContent, svg);
    }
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
