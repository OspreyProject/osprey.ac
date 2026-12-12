// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import test from 'node:test';
import assert from 'node:assert/strict';
import {initGiving} from './giving.ts';
import {createWindow, jsonResponse, runInline, settle, stubFetch, type TestWindow} from '../test/dom.ts';

const markup = '<p id="giving-total">$0.00</p><p id="giving-detail">Loading</p>';

const load = async (response: Response | Error, inline = false) => {
    const window = createWindow(markup);
    const calls = stubFetch(window, response);

    if (inline) {
        runInline(window, initGiving);
    } else {
        initGiving(window);
    }

    await settle();
    return {window, calls, text: (id: string) => window.document.getElementById(id)!.textContent};
};

test('shows the lifetime total and the latest donation period', async () => {
    const {calls, text} = await load(jsonResponse({lifetime_donated_cents: 123456, grant_count: 3, last_period: '2026-10-31'}));

    assert.equal(calls[0].url, 'https://console.osprey.ac/giving');
    assert.deepEqual(calls[0].init, {method: 'GET', mode: 'cors', credentials: 'omit'});
    assert.equal(text('giving-total'), '$1,234.56');
    assert.equal(text('giving-detail'), '3 donations to date, the latest covering revenue through October 31, 2026.');
});

test('uses the singular for one donation and leaves the date out when the period is not a day', async () => {
    const {text} = await load(jsonResponse({lifetime_donated_cents: 500, grant_count: 1, last_period: '2026-10'}));
    assert.equal(text('giving-total'), '$5.00');
    assert.equal(text('giving-detail'), '1 donation to date, the latest covering revenue through .');

    const missing = await load(jsonResponse({lifetime_donated_cents: 500, grant_count: 2}));
    assert.equal(missing.text('giving-detail'), '2 donations to date, the latest covering revenue through .');
});

test('before the first donation, says when it will be made', async () => {
    const {text} = await load(jsonResponse({}));
    assert.equal(text('giving-total'), '$0.00');
    assert.equal(text('giving-detail'), 'The first donation is made once the pledge begins accruing.');
});

test('a failed request or an error status keeps the total and explains', async () => {
    for (const response of [jsonResponse({error: 'down'}, 503), new TypeError('fetch failed')]) {
        const {text} = await load(response);
        assert.equal(text('giving-total'), '$0.00');
        assert.equal(text('giving-detail'), 'The live figure could not be loaded right now.');
    }
});

test('does nothing without the giving markup or fetch', () => {
    for (const body of ['', '<p id="giving-total"></p>']) {
        const window = createWindow(body);
        const calls = stubFetch(window);
        initGiving(window);
        assert.equal(calls.length, 0);
    }

    const noFetch: TestWindow = createWindow(markup);
    assert.doesNotThrow(() => initGiving(noFetch));
    assert.equal(noFetch.document.getElementById('giving-detail')!.textContent, 'Loading');
});

test('works when inlined into a page', async () => {
    const {text} = await load(jsonResponse({lifetime_donated_cents: 100, grant_count: 2, last_period: '2026-01-31'}), true);
    assert.equal(text('giving-detail'), '2 donations to date, the latest covering revenue through January 31, 2026.');
});
