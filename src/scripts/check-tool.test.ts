// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import test from 'node:test';
import assert from 'node:assert/strict';
import {initCheckTool} from './check-tool.ts';
import {providers} from '../data/providers.ts';
import {
    createWindow, jsonResponse, runInline, settle, streamResponse, stubFetch, submit, type, type FetchCall,
    type TestWindow
} from '../test/dom.ts';

// The checker markup CheckTool.astro renders in its idle state, one card per listed provider
const markup = (scanned = '') => `
    <form id="scan-form" novalidate>
        <input id="url-input" type="url"/>
        <button id="scan-button" type="submit" disabled>Scan</button>
        <p id="scan-error" role="alert" hidden></p>
        <p id="captcha-note" role="status" hidden></p>
    </form>
    <section id="summary" hidden>
        <span id="summary-badge"><span id="summary-badge-label"></span></span>
        <span id="summary-text"></span>
        <span id="summary-url-label" hidden>URL</span><span id="summary-url" hidden></span>
        <span id="summary-age-label" hidden>Last Scan</span>
        <span id="summary-age" hidden ${scanned ? `data-scanned="${scanned}"` : ''}>2026-12-01</span>
    </section>
    <section id="results" hidden>
        ${providers.map(p => `
            <li class="provider-card" data-provider="${p.id}" data-state="idle">
                <span class="provider-name">${p.name}</span>
                <span class="status-label">Idle</span>
            </li>`).join('')}
    </section>
    <p id="disclaimer" hidden></p>`;

interface Page {
    window: TestWindow;
    el: <T extends HTMLElement = HTMLElement>(id: string) => T;
    calls: FetchCall[];
    resets: () => number;
}

const setUp = (responses: (Response | Error | (() => Promise<Response>))[] = [],
               options: {url?: string; scanned?: string; inline?: boolean; body?: string} = {}): Page => {
    const window = createWindow(options.body ?? markup(options.scanned), options.url ?? 'https://osprey.ac/check/');
    const calls = stubFetch(window, ...responses);
    let resets = 0;
    window.turnstile = {reset: () => resets++};

    if (options.inline) {
        runInline(window, initCheckTool);
    } else {
        initCheckTool(window);
    }

    const el = <T extends HTMLElement = HTMLElement>(id: string) => window.document.getElementById(id) as T;
    return {window, el, calls, resets: () => resets};
};

const card = (page: Page, id: string) => page.window.document.querySelector(`[data-provider="${id}"]`)!;
const cardState = (page: Page, id: string) => card(page, id).getAttribute('data-state');
const cardLabel = (page: Page, id: string) => card(page, id).querySelector('.status-label')!.textContent;
const badge = (page: Page) => [page.el('summary-badge-label').textContent, page.el('summary-badge').getAttribute('data-tone')];
const summaryText = (page: Page) => page.el('summary-text').textContent;
const error = (page: Page) => page.el('scan-error').hidden ? null : page.el('scan-error').textContent;
const button = (page: Page) => page.el<HTMLButtonElement>('scan-button');
const input = (page: Page) => page.el<HTMLInputElement>('url-input');
const solveCaptcha = (page: Page, token = 'captcha-token') => (page.window.onSuccess as (token: string) => void)(token);

const ndjson = (...events: object[]) => events.map(event => JSON.stringify(event)).join('\n');
const result = (provider: string, value: string) => ({type: 'result', provider, result: value});

// Types a URL, solves the captcha, submits, and waits for the scan to finish
const scan = async (page: Page, url = 'example.com') => {
    type(page.window, input(page), url);
    solveCaptcha(page);
    submit(page.window, page.el<HTMLFormElement>('scan-form'));
    await settle();
};

test('the scan button is enabled only for a public http or https URL', () => {
    const page = setUp();
    const cases: [string, boolean][] = [
        ['', false],
        ['   ', false],
        ['example.com', true],
        ['HTTP://Example.com/path?q=1', true],
        ['https://sub.example.co.uk', true],
        ['ftp://example.com', false],
        ['https://', false],
        ['https://intranet', false],
        ['https://localhost', false], // DevSkim: ignore DS162092 (a local host that must be refused)
        ['https://printer.local', false],
        ['https://10.0.0.1', false],
        ['https://127.0.0.1', false], // DevSkim: ignore DS162092 (a loopback address that must be refused)
        ['https://0.1.2.3', false],
        ['https://169.254.1.1', false],
        ['https://172.16.0.1', false],
        ['https://172.31.255.255', false],
        ['https://192.168.1.1', false],
        ['https://169.1.1.1', true],
        ['https://172.15.0.1', true],
        ['https://172.32.0.1', true],
        ['https://192.169.1.1', true],
        ['https://8.8.8.8', true],
        ['https://exa mple.com', false],
    ];

    assert.equal(button(page).disabled, true);

    for (const [value, enabled] of cases) {
        type(page.window, input(page), value);
        assert.equal(button(page).disabled, !enabled, `"${value}"`);
    }
});

test('an invalid URL or a missing captcha stops the scan with a message', () => {
    const page = setUp();
    type(page.window, input(page), 'https://localhost'); // DevSkim: ignore DS162092 (a local host that must be refused)
    submit(page.window, page.el<HTMLFormElement>('scan-form'));
    assert.equal(error(page), 'Enter a full http or https URL, for example https://example.com');

    type(page.window, input(page), 'example.com');
    assert.equal(error(page), null, 'typing clears the error');
    submit(page.window, page.el<HTMLFormElement>('scan-form'));
    assert.equal(page.el('captcha-note').hidden, false);
    assert.equal(page.el('captcha-note').textContent, 'Please wait a moment before scanning this URL.');
    assert.equal(page.calls.length, 0);

    solveCaptcha(page);
    assert.equal(page.el('captcha-note').hidden, true);
    assert.equal(page.el('captcha-note').textContent, '');
});

test('a scan streams each provider result into its card and ends with a verdict', async () => {
    let finishStream: (() => void) | undefined;
    const encoder = new TextEncoder();

    // A stream left open after its first events shows the in-progress state
    const response = new Response(new ReadableStream({
        start(controller) {
            controller.enqueue(encoder.encode(ndjson(result('openphish', 'phishing')) + '\n{"type":"res'));
            finishStream = () => {
                controller.enqueue(encoder.encode('ult","provider":"quad9","result":"allowed"}\n'));
                controller.enqueue(encoder.encode(ndjson(result('validin', 'malicious'))));
                controller.close();
            };
        },
    }));

    const page = setUp([response]);
    type(page.window, input(page), 'example.com');
    solveCaptcha(page);
    submit(page.window, page.el<HTMLFormElement>('scan-form'));
    await settle();

    assert.equal(input(page).value, 'https://example.com');
    assert.equal(button(page).disabled, true);
    assert.equal(button(page).textContent, 'Scanning');
    assert.equal(page.el('results').hidden, false);
    assert.equal(page.el('disclaimer').hidden, false);
    assert.equal(page.el('summary-url').textContent, 'https://example.com');
    assert.equal(page.el('summary-age').hidden, true);
    assert.deepEqual(badge(page), ['Scanning', 'waiting']);
    assert.equal(summaryText(page), `Scanning ${providers.length} security providers`);
    assert.equal(cardState(page, 'openphish'), 'phishing');
    assert.equal(cardLabel(page, 'openphish'), 'Phishing');
    assert.equal(card(page, 'openphish').getAttribute('data-tone'), 'danger');
    assert.equal(cardState(page, 'cloudflare'), 'waiting');

    // A second submit while scanning is ignored
    submit(page.window, page.el<HTMLFormElement>('scan-form'));

    finishStream!();
    await settle();

    assert.equal(page.calls.length, 1);
    assert.equal(page.calls[0].url, 'https://api.osprey.ac/check');
    assert.deepEqual(JSON.parse(String(page.calls[0].init?.body)),
        {url: 'https://example.com', token: 'captcha-token', force: false});
    assert.equal(cardState(page, 'quad9'), 'allowed');
    assert.equal(cardState(page, 'validin'), 'malicious', 'a final event without a newline still counts');
    assert.equal(cardState(page, 'cloudflare'), 'failed', 'a provider that never answered is unavailable');
    assert.equal(cardLabel(page, 'cloudflare'), 'Unavailable');
    assert.deepEqual(badge(page), ['Unsafe', 'danger']);
    assert.equal(summaryText(page), '2 providers flagged this URL');
    assert.equal(page.el('summary-age').textContent, 'Just now');
    assert.equal(page.el('summary-age').hidden, false);
    assert.equal(button(page).textContent, 'Scan');
    assert.equal(button(page).disabled, false);
    assert.equal(page.resets(), 1);
});

test('unknown, unlisted, malformed, and blank stream lines never reach the cards or the verdict', async () => {
    const page = setUp([streamResponse([
        '\n   \nnot json\n',
        ndjson(
            result('unlisted-feed', 'phishing'),
            result('quad9', 'constructor'),
            result('cloudflare', 'allowed'),
            {type: 'progress'},
        ) + '\n',
    ])]);
    await scan(page);

    assert.equal(cardState(page, 'quad9'), 'failed');
    assert.equal(cardState(page, 'cloudflare'), 'allowed');
    assert.deepEqual(badge(page), ['Safe', 'safe']);
    assert.equal(summaryText(page), 'No providers flagged this URL');
});

test('the verdict weighs who flagged the URL', async () => {
    const cases: [object[], string[], string][] = [
        [[result('phishunt-io', 'phishing')], ['Caution', 'warn'], '1 provider flagged this URL'],
        [[result('openphish', 'phishing')], ['Unsafe', 'danger'], '1 provider flagged this URL'],
        [[result('alphamountain', 'suspicious')], ['Caution', 'warn'], '1 provider flagged this URL'],
        [[result('alphamountain', 'malicious')], ['Unsafe', 'danger'], '1 provider flagged this URL'],
        [[result('phishunt-io', 'phishing'), result('quad9', 'malicious')], ['Unsafe', 'danger'], '2 providers flagged this URL'],
        [[result('quad9', 'allowed')], ['Safe', 'safe'], 'No providers flagged this URL'],
        [[result('quad9', 'failed')], ['Unavailable', 'muted'], 'No providers could check this URL'],
        [[result('quad9', 'allowed'), {type: 'error', message: 'Scan interrupted.'}], ['Unavailable', 'muted'],
            'The scan did not complete, so this URL could not be confirmed safe'],
        [[{type: 'error'}], ['Unavailable', 'muted'], 'No providers could check this URL'],
    ];

    for (const [events, expectedBadge, text] of cases) {
        const page = setUp([streamResponse([ndjson(...events) + '\n'])]);
        await scan(page);
        assert.deepEqual(badge(page), expectedBadge, JSON.stringify(events));
        assert.equal(summaryText(page), text, JSON.stringify(events));
    }
});

test('a provider flagged earlier in the stream and cleared later keeps its flag in the count', async () => {
    const page = setUp([streamResponse([ndjson(result('alphamountain', 'phishing'), result('alphamountain', 'allowed')) + '\n'])]);
    await scan(page);
    assert.deepEqual(badge(page), ['Caution', 'warn']);
    assert.equal(cardState(page, 'alphamountain'), 'allowed');
});

test('a stream error is shown and marks the scan incomplete', async () => {
    const page = setUp([streamResponse([ndjson({type: 'error', message: 'Scan interrupted.'}) + '\n'])]);
    await scan(page);
    assert.equal(error(page), 'Scan interrupted.');

    const fallback = setUp([streamResponse([ndjson({type: 'error'}) + '\n'])]);
    await scan(fallback);
    assert.equal(error(fallback), 'The scan could not be completed.');
});

test('a refused scan explains why and puts waiting cards back to idle', async () => {
    const cases: [Response | Error | (() => Promise<Response>), string][] = [
        [new Response(null, {status: 429}), 'Too many scans from your network. Please wait a moment and try again.'],
        [new Response(null, {status: 403}), 'The captcha could not be verified. Please solve it again.'],
        [new Response(null, {status: 400}), 'That URL could not be scanned. Check the address and try again.'],
        [new Response('down', {status: 503}), 'The scan service is unavailable right now. Please try again later.'],
        [new Response(null, {status: 200}), 'The scan service is unavailable right now. Please try again later.'],
        [new TypeError('Failed to fetch'), 'Failed to fetch'],
        [() => Promise.reject('offline'), 'The scan could not be completed.'],
    ];

    for (const [response, message] of cases) {
        const page = setUp([response]);
        await scan(page);

        assert.equal(error(page), message);
        assert.equal(page.el('summary').hidden, true);
        assert.equal(cardState(page, 'quad9'), 'idle');
        assert.equal(cardLabel(page, 'quad9'), 'Idle');
        assert.equal(button(page).textContent, 'Scan');
        assert.equal(button(page).disabled, false);
        assert.equal(page.resets(), 1);
    }
});

test('cards that answered before a scan failed keep their result', async () => {
    let sent = false;

    // The connection drops after the first chunk has been read
    const page = setUp([() => Promise.resolve(new Response(new ReadableStream({
        pull(controller) {
            if (sent) {
                controller.error(new TypeError('network error'));
                return;
            }

            sent = true;
            controller.enqueue(new TextEncoder().encode(ndjson(result('quad9', 'allowed')) + '\n'));
        },
    })))]);
    await scan(page);

    assert.equal(error(page), 'network error');
    assert.equal(cardState(page, 'quad9'), 'allowed');
    assert.equal(cardState(page, 'cloudflare'), 'idle');
});

test('a used or expired captcha must be solved again; without the widget nothing is reset', async () => {
    const page = setUp([streamResponse([''])]);
    await scan(page);

    submit(page.window, page.el<HTMLFormElement>('scan-form'));
    assert.equal(page.el('captcha-note').hidden, false, 'the token was spent by the first scan');

    solveCaptcha(page);
    (page.window.onExpired as () => void)();
    page.el('captcha-note').hidden = true;
    submit(page.window, page.el<HTMLFormElement>('scan-form'));
    assert.equal(page.el('captcha-note').hidden, false);

    const noWidget = setUp([streamResponse([''])]);
    delete noWidget.window.turnstile;
    await scan(noWidget);
    assert.equal(button(noWidget).textContent, 'Scan');
});

test('a solved captcha without a captcha note on the page is still accepted', async () => {
    const page = setUp([streamResponse([ndjson(result('quad9', 'allowed')) + '\n'])]);
    page.el('captcha-note').remove();
    solveCaptcha(page);
    page.window.document.body.append(Object.assign(page.window.document.createElement('p'), {id: 'captcha-note'}));

    type(page.window, input(page), 'example.com');
    submit(page.window, page.el<HTMLFormElement>('scan-form'));
    await settle();
    assert.deepEqual(badge(page), ['Safe', 'safe']);
});

const stored = {
    found: true,
    url: 'https://example.com/',
    total: 30,
    lastScanned: Date.now() - 3 * 3600 * 1000,
    results: {openphish: ['phishing'], quad9: ['allowed', 'phishing'], cloudflare: [], 'control-d': ['bogus']},
};

test('a ?url= link shows the stored result without scanning and offers a forced rescan', async () => {
    const page = setUp([jsonResponse(stored)], {
        url: 'https://osprey.ac/check/?url=example.com',
        body: `<link rel="canonical" href="https://osprey.ac/check/"/><meta name="robots" content="index"/>${markup()}`,
    });
    await settle();

    assert.equal(page.calls[0].url, 'https://api.osprey.ac/result?url=example.com');
    assert.equal(page.window.document.querySelector('meta[name="robots"]')!.getAttribute('content'), 'noindex, follow');
    assert.equal(page.window.document.querySelector('link[rel="canonical"]')!.getAttribute('href'), 'https://osprey.ac/check/');
    assert.equal(input(page).value, 'example.com');
    assert.equal(cardState(page, 'openphish'), 'phishing');
    assert.equal(cardState(page, 'quad9'), 'allowed');
    assert.equal(cardState(page, 'cloudflare'), 'failed');
    assert.equal(cardState(page, 'control-d'), 'failed');
    assert.deepEqual(badge(page), ['Unsafe', 'danger']);
    assert.equal(page.el('summary-url').textContent, 'https://example.com/');
    assert.equal(page.el('summary-age').textContent, '3 hours ago');
    assert.equal(button(page).textContent, 'Scan again');

    // Editing to another URL turns the rescan back into a normal scan, and editing back restores it
    type(page.window, input(page), 'other.com');
    assert.equal(button(page).textContent, 'Scan');
    type(page.window, input(page), 'example.com');
    assert.equal(button(page).textContent, 'Scan again');

    page.window.fetch = stubFetchOnce(page, streamResponse(['']));
    solveCaptcha(page);
    submit(page.window, page.el<HTMLFormElement>('scan-form'));
    await settle();
    assert.equal(JSON.parse(String(page.calls[1].init?.body)).force, true);
    assert.equal(button(page).textContent, 'Scan');

    // After the rescan, editing no longer arms a forced scan
    type(page.window, input(page), 'example.com ');
    assert.equal(button(page).textContent, 'Scan');
});

// Replaces the page's fetch stub with one more response, keeping the call log
function stubFetchOnce(page: Page, response: Response): typeof fetch {
    return (async (url: string | URL | Request, init?: RequestInit) => {
        page.calls.push({url: String(url), init});
        return response;
    }) as typeof fetch;
}

test('a stored result falls back to the input URL and the card count, and adds a robots tag when missing', async () => {
    const page = setUp([jsonResponse({found: true, results: {quad9: ['allowed']}})], {
        url: 'https://osprey.ac/check/?url=https%3A%2F%2Fexample.com',
    });
    await settle();

    assert.equal(page.window.document.querySelector('meta[name="robots"]')!.getAttribute('content'), 'noindex, follow');
    assert.equal(page.el('summary-url').textContent, 'https://example.com');
    assert.equal(page.el('summary-age').hidden, true);
    assert.deepEqual(badge(page), ['Safe', 'safe']);

    const noResults = setUp([jsonResponse({found: true})], {url: 'https://osprey.ac/check/?url=example.com'});
    await settle();
    assert.deepEqual(badge(noResults), ['Unavailable', 'muted']);
});

test('a missing, failed, or empty lookup leaves the form ready for a manual scan', async () => {
    const cases: (Response | Error)[] = [
        jsonResponse({found: false}),
        jsonResponse(null),
        new Response('missing', {status: 404}),
        new TypeError('Failed to fetch'),
        new Response('not json'),
    ];

    for (const response of cases) {
        const page = setUp([response], {url: 'https://osprey.ac/check/?url=example.com'});
        await settle();

        assert.equal(page.el('results').hidden, true);
        assert.equal(input(page).value, 'example.com');
        assert.equal(button(page).disabled, false);
        assert.equal(button(page).textContent, 'Scan');
    }

    const none = setUp([], {url: 'https://osprey.ac/check/?url='});
    assert.equal(none.calls.length, 0);
});

test('a lookup that answers after a scan started or the URL changed is dropped', async () => {
    let answer: ((response: Response) => void) | undefined;
    const pending = () => new Promise<Response>(resolve => {
        answer = resolve;
    });

    const scanned = setUp([pending, streamResponse([ndjson(result('quad9', 'allowed')) + '\n'])],
        {url: 'https://osprey.ac/check/?url=example.com'});
    solveCaptcha(scanned);
    submit(scanned.window, scanned.el<HTMLFormElement>('scan-form'));
    await settle();
    answer!(jsonResponse(stored));
    await settle();
    assert.equal(cardState(scanned, 'openphish'), 'failed', 'the live scan result stays');
    assert.equal(button(scanned).textContent, 'Scan');

    const midScan = setUp([pending, () => new Promise<Response>(() => {})], {url: 'https://osprey.ac/check/?url=example.com'});
    solveCaptcha(midScan);
    submit(midScan.window, midScan.el<HTMLFormElement>('scan-form'));
    await settle();
    answer!(jsonResponse(stored));
    await settle();
    assert.equal(cardState(midScan, 'openphish'), 'waiting');

    const edited = setUp([pending], {url: 'https://osprey.ac/check/?url=example.com'});
    type(edited.window, input(edited), 'other.com');
    answer!(jsonResponse(stored));
    await settle();
    assert.equal(edited.el('results').hidden, true);
    assert.equal(button(edited).textContent, 'Scan');
});

test('editing the URL during a scan does not touch the rescan state', async () => {
    const page = setUp([jsonResponse(stored), () => new Promise<Response>(() => {})],
        {url: 'https://osprey.ac/check/?url=example.com'});
    await settle();

    solveCaptcha(page);
    submit(page.window, page.el<HTMLFormElement>('scan-form'));
    await settle();
    type(page.window, input(page), 'other.com');
    assert.equal(button(page).textContent, 'Scanning');
});

test('a pre-rendered result page restates its scan date as a relative time', () => {
    const day = 86400 * 1000;
    const cases: [number, string][] = [
        [Date.now() - 2 * 365 * day, '2 years ago'],
        [Date.now() - 400 * day, 'a year ago'],
        [Date.now() - 45 * day, 'a month ago'],
        [Date.now() - 3 * day, '3 days ago'],
        // The script writes "a" before every singular unit, including "hour"
        [Date.now() - 90 * 60 * 1000, 'a hour ago'],
        [Date.now() - 5 * 60 * 1000, '5 minutes ago'],
        [Date.now() - 20 * 1000, 'Just now'],
        [Date.now() + 60 * 1000, 'Just now'],
    ];

    for (const [scanned, text] of cases) {
        const page = setUp([], {scanned: String(scanned)});
        assert.equal(page.el('summary-age').textContent, text);
    }

    const plain = setUp();
    assert.equal(plain.el('summary-age').textContent, '2026-12-01');
});

test('a card without a status label still records its state', async () => {
    const page = setUp([streamResponse([ndjson(result('quad9', 'allowed')) + '\n'])]);
    card(page, 'quad9').querySelector('.status-label')!.remove();
    await scan(page);
    assert.equal(cardState(page, 'quad9'), 'allowed');
});

test('a lone flag from a card without a name is weighed as non-authoritative', async () => {
    const page = setUp([streamResponse([ndjson(result('openphish', 'phishing')) + '\n'])]);
    card(page, 'openphish').querySelector('.provider-name')!.remove();
    await scan(page);
    assert.deepEqual(badge(page), ['Caution', 'warn']);
});

test('works when inlined into a page', async () => {
    const page = setUp([streamResponse([ndjson(result('openphish', 'phishing')) + '\n'])], {inline: true});
    await scan(page);
    assert.deepEqual(badge(page), ['Unsafe', 'danger']);
});
