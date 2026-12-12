// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import test from 'node:test';
import assert from 'node:assert/strict';
import {initContact} from './contact.ts';
import {
    createWindow, jsonResponse, runInline, settle, stubFetch, submit, type, type FetchCall, type TestWindow
} from '../test/dom.ts';

// The contact form markup contact.astro renders, with one category that needs a company and one that does not
const markup = `
    <form id="contact-form" novalidate>
        <select id="category" required>
            <option value="" selected disabled>Choose one</option>
            <option value="business" data-company="Company">Business</option>
            <option value="support" data-company="">Support</option>
        </select>
        <input id="name" type="text"/>
        <input id="email" type="email"/>
        <span id="company-mark" class="opt">(optional)</span>
        <input id="company" type="text"/>
        <textarea id="message"></textarea>
        <p id="contact-error" role="alert" hidden></p>
        <p id="captcha-note" role="status" hidden></p>
        <button id="contact-button" type="submit">Send message</button>
    </form>
    <section id="contact-done" hidden><h2 id="done-title"></h2><p id="done-text"></p></section>`;

const verifyToken = 'a'.repeat(48);

interface Page {
    window: TestWindow;
    el: <T extends HTMLElement = HTMLInputElement>(id: string) => T;
    calls: FetchCall[];
    resets: () => number;
}

const setUp = (responses: (Response | Error)[] = [], url = 'https://osprey.ac/contact/', inline = false): Page => {
    const window = createWindow(markup, url);
    const calls = stubFetch(window, ...responses);
    let resets = 0;
    window.turnstile = {reset: () => resets++};

    if (inline) {
        runInline(window, initContact);
    } else {
        initContact(window);
    }

    const el = <T extends HTMLElement = HTMLInputElement>(id: string) => window.document.getElementById(id) as T;
    return {window, el, calls, resets: () => resets};
};

const choose = (page: Page, value: string) => {
    const select = page.el<HTMLSelectElement>('category');
    select.value = value;
    select.dispatchEvent(new page.window.Event('change', {bubbles: true}));
};

const fill = (page: Page, fields: {category?: string; name?: string; email?: string; company?: string; message?: string}) => {
    if (fields.category !== undefined) {
        choose(page, fields.category);
    }

    for (const id of ['name', 'email', 'company', 'message'] as const) {
        if (fields[id] !== undefined) {
            type(page.window, page.el(id), fields[id]!);
        }
    }
};

const valid = {category: 'support', name: ' Pat ', email: 'pat+osprey@example.co.uk', message: '  Hello there, team!  '};
const solveCaptcha = (page: Page, token = 'captcha-token') => (page.window.onSuccess as (token: string) => void)(token);
const invalid = (page: Page, id: string) => page.el(id).classList.contains('invalid');
const error = (page: Page) => page.el('contact-error').hidden ? null : page.el('contact-error').textContent;

test('the company field is required only for business categories', () => {
    const page = setUp();
    const mark = page.el('company-mark');

    assert.equal(mark.textContent, '(optional)');
    assert.equal(page.el('company').required, false);

    choose(page, 'business');
    assert.equal(mark.textContent, '*');
    assert.equal(mark.className, 'req');
    assert.equal(mark.getAttribute('aria-hidden'), 'true');
    assert.equal(page.el('company').required, true);

    choose(page, 'support');
    assert.equal(mark.textContent, '(optional)');
    assert.equal(mark.className, 'opt');
    assert.equal(mark.getAttribute('aria-hidden'), 'false');
    assert.equal(page.el('company').required, false);

    page.el<HTMLSelectElement>('category').selectedIndex = -1;
    page.el('category').dispatchEvent(new page.window.Event('change'));
    assert.equal(page.el('company').required, false);
});

test('an empty submission marks every required field and says so', () => {
    const page = setUp();
    submit(page.window, page.el<HTMLFormElement>('contact-form'));

    for (const id of ['category', 'name', 'email', 'message']) {
        assert.ok(invalid(page, id), `${id} is marked invalid`);
    }
    assert.ok(!invalid(page, 'company'));
    assert.equal(error(page), 'Please fill out all required fields.');
    assert.equal(page.calls.length, 0);
});

test('a malformed email gets its own message; a missing company or short message does not', () => {
    const page = setUp();
    fill(page, {...valid, email: 'pat@example'});
    submit(page.window, page.el<HTMLFormElement>('contact-form'));
    assert.ok(invalid(page, 'email'));
    assert.equal(error(page), 'Please enter a valid email address.');

    fill(page, {category: 'business', email: valid.email, message: 'Too short'});
    submit(page.window, page.el<HTMLFormElement>('contact-form'));
    assert.ok(!invalid(page, 'email'));
    assert.ok(invalid(page, 'company'));
    assert.ok(invalid(page, 'message'));
    assert.equal(error(page), 'Please fill out all required fields.');
    assert.equal(page.calls.length, 0);
});

test('editing a field or the category clears its mark and the error', () => {
    const page = setUp();
    submit(page.window, page.el<HTMLFormElement>('contact-form'));

    type(page.window, page.el('name'), 'Pat');
    assert.ok(!invalid(page, 'name'));
    assert.ok(invalid(page, 'email'));

    choose(page, 'support');
    assert.ok(!invalid(page, 'category'));
    assert.equal(error(page), null);
});

test('a complete form waits for the captcha before sending', () => {
    const page = setUp();
    fill(page, valid);
    submit(page.window, page.el<HTMLFormElement>('contact-form'));

    assert.equal(page.el('captcha-note').hidden, false);
    assert.equal(page.el('captcha-note').textContent, 'Please wait a moment before sending your message.');
    assert.equal(page.calls.length, 0);

    solveCaptcha(page);
    assert.equal(page.el('captcha-note').hidden, true);
    assert.equal(page.el('captcha-note').textContent, '');
});

test('sends the trimmed message with the captcha token, then asks the sender to confirm by email', async () => {
    const page = setUp([jsonResponse({ok: true})]);
    fill(page, {...valid, company: ' Acme '});
    solveCaptcha(page);
    submit(page.window, page.el<HTMLFormElement>('contact-form'));

    assert.equal(page.el<HTMLButtonElement>('contact-button').disabled, true);
    assert.equal(page.el('contact-button').textContent, 'Sending');

    // A second submit while the first is in flight is ignored
    submit(page.window, page.el<HTMLFormElement>('contact-form'));
    await settle();

    assert.equal(page.calls.length, 1);
    assert.equal(page.calls[0].url, 'https://api.osprey.ac/contact/submit');
    assert.equal(page.calls[0].init?.method, 'POST');
    assert.deepEqual(JSON.parse(String(page.calls[0].init?.body)), {
        category: 'support', name: 'Pat', email: 'pat+osprey@example.co.uk', company: 'Acme',
        message: 'Hello there, team!', token: 'captcha-token',
    });

    assert.equal(page.el('contact-form').hidden, true);
    assert.equal(page.el('contact-done').hidden, false);
    assert.equal(page.el('done-title').textContent, 'Check your inbox');
    assert.match(page.el('done-text').textContent!, /^We sent a confirmation link to pat\+osprey@example\.co\.uk\. /);
    assert.equal(page.el<HTMLButtonElement>('contact-button').disabled, false);
    assert.equal(page.el('contact-button').textContent, 'Send message');
    assert.equal(page.resets(), 1);
});

test('a rejected message shows the server error, or a fallback, and needs a new captcha', async () => {
    const cases: [Response | Error, string][] = [
        [jsonResponse({error: 'Too many messages.'}, 429), 'Too many messages.'],
        [new Response('<html>Bad gateway</html>', {status: 502}),
            'Your message could not be sent right now. Please try again later or email support@osprey.ac.'],
        [jsonResponse({}, 500),
            'Your message could not be sent right now. Please try again later or email support@osprey.ac.'],
        [new TypeError('Failed to fetch'), 'Failed to fetch'],
    ];

    for (const [response, message] of cases) {
        const page = setUp([response]);
        fill(page, valid);
        solveCaptcha(page);
        submit(page.window, page.el<HTMLFormElement>('contact-form'));
        await settle();

        assert.equal(error(page), message);
        assert.equal(page.el('contact-form').hidden, false);
        assert.equal(page.el('contact-button').textContent, 'Send message');

        // The token was spent, so the next submit waits for a new one
        submit(page.window, page.el<HTMLFormElement>('contact-form'));
        assert.equal(page.el('captcha-note').hidden, false);
        assert.equal(page.calls.length, 1);
    }
});

test('a failure without a message falls back to a generic one', async () => {
    const page = setUp();
    page.window.fetch = (() => Promise.reject('offline')) as unknown as typeof fetch;
    fill(page, valid);
    solveCaptcha(page);
    submit(page.window, page.el<HTMLFormElement>('contact-form'));
    await settle();

    assert.equal(error(page), 'Your message could not be sent.');
});

test('an expired captcha must be solved again; without the widget nothing is reset', async () => {
    const page = setUp([jsonResponse({ok: true})]);
    fill(page, valid);
    solveCaptcha(page);
    (page.window.onExpired as () => void)();
    submit(page.window, page.el<HTMLFormElement>('contact-form'));
    assert.equal(page.el('captcha-note').hidden, false);

    delete page.window.turnstile;
    solveCaptcha(page);
    submit(page.window, page.el<HTMLFormElement>('contact-form'));
    await settle();
    assert.equal(page.el('done-title').textContent, 'Check your inbox');
});

test('a solved captcha without a captcha note on the page is still accepted', async () => {
    const page = setUp([jsonResponse({ok: true})]);
    page.el('captcha-note').remove();
    solveCaptcha(page);
    page.window.document.body.append(Object.assign(page.window.document.createElement('p'), {id: 'captcha-note'}));

    fill(page, valid);
    submit(page.window, page.el<HTMLFormElement>('contact-form'));
    await settle();
    assert.equal(page.el('done-title').textContent, 'Check your inbox');
});

test('a verification link confirms the message and cleans the address bar', async () => {
    const page = setUp([jsonResponse({ok: true})], `https://osprey.ac/contact/?verify=${verifyToken}`);

    assert.equal(page.el('done-title').textContent, 'Confirming');
    await settle();

    assert.equal(page.calls[0].url, 'https://api.osprey.ac/contact/verify');
    assert.deepEqual(JSON.parse(String(page.calls[0].init?.body)), {token: verifyToken});
    assert.equal(page.el('done-title').textContent, 'Message delivered');
    assert.equal(page.el('contact-form').hidden, true);
    assert.equal(page.window.location.href, 'https://osprey.ac/contact/');
});

test('a failed verification returns to the form with the reason', async () => {
    const cases: [Response | Error, string][] = [
        [jsonResponse({error: 'This link has expired.'}, 410), 'This link has expired.'],
        [new Response('oops', {status: 500}), 'This verification link could not be confirmed.'],
        [new TypeError('Failed to fetch'), 'Failed to fetch'],
    ];

    for (const [response, message] of cases) {
        const page = setUp([response], `https://osprey.ac/contact/?verify=${verifyToken}`);
        await settle();

        assert.equal(error(page), message);
        assert.equal(page.el('contact-done').hidden, true);
        assert.equal(page.el('contact-form').hidden, false);
        assert.equal(page.window.location.search, '');
    }
});

test('a verification failure without a message falls back to a generic one, even without history', async () => {
    const window = createWindow(markup, `https://osprey.ac/contact/?verify=${verifyToken}`);
    window.fetch = (() => Promise.reject(null)) as unknown as typeof fetch;
    Object.defineProperty(window, 'history', {value: undefined});
    initContact(window);
    await settle();

    assert.equal(window.document.getElementById('contact-error')!.textContent,
        'This verification link could not be confirmed.');
});

test('ignores a malformed verification token', async () => {
    for (const token of ['short', 'a'.repeat(65), `${'a'.repeat(47)}!`]) {
        const page = setUp([], `https://osprey.ac/contact/?verify=${encodeURIComponent(token)}`);
        await settle();
        assert.equal(page.calls.length, 0);
        assert.equal(page.el('contact-form').hidden, false);
    }
});

test('works when inlined into a page', async () => {
    const page = setUp([jsonResponse({ok: true})], 'https://osprey.ac/contact/', true);
    fill(page, valid);
    solveCaptcha(page);
    submit(page.window, page.el<HTMLFormElement>('contact-form'));
    await settle();
    assert.equal(page.el('done-title').textContent, 'Check your inbox');
});
