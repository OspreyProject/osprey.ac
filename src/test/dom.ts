// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// Shared helpers for the browser script tests: a fresh jsdom window per test, a way to run a script
// exactly as a page inlines it, and response builders for stubbed fetch calls.

import {JSDOM} from 'jsdom';
import {inlineScript, type BrowserWindow} from '../scripts/inline.ts';

export type TestWindow = BrowserWindow & Record<string, unknown>;

// A window whose body holds the given markup. Scripts may run only through window.eval, which
// the inlined-script checks use.
export const createWindow = (body: string, url = 'https://osprey.ac/'): TestWindow => {
    const window = new JSDOM(`<!doctype html><html><head></head><body>${body}</body></html>`, {
        url,
        runScripts: 'outside-only',
        pretendToBeVisual: true,
    }).window as unknown as TestWindow;

    // Browsers reflect img.loading to the loading attribute; jsdom does not implement the property
    if (!('loading' in window.HTMLImageElement.prototype)) {
        Object.defineProperty(window.HTMLImageElement.prototype, 'loading', {
            get(this: HTMLImageElement) {
                return this.getAttribute('loading') === 'lazy' ? 'lazy' : 'eager';
            },
            set(this: HTMLImageElement, value: string) {
                this.setAttribute('loading', value);
            },
        });
    }
    return window;
};

// Runs a script function the way a page ships it: as the text of an inline script, evaluated in
// the window's own global scope. A function that reaches for anything outside its own body (an
// import, a module constant) fails here even though calling it directly would work.
export const runInline = (window: TestWindow, fn: (window: BrowserWindow) => void): void => {
    (window as unknown as {eval: (code: string) => unknown}).eval(inlineScript(fn)); // DevSkim: ignore DS189424 (test-only; runs this repository's own function)
};

// Lets pending promise callbacks and fetch stubs settle.
export const settle = async (rounds = 10): Promise<void> => {
    for (let i = 0; i < rounds; i++) {
        await new Promise(resolve => setImmediate(resolve));
    }
};

export const jsonResponse = (body: unknown, status = 200): Response =>
    new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}});

// A streamed response that delivers each chunk as a separate read.
export const streamResponse = (chunks: string[], status = 200): Response => {
    const encoder = new TextEncoder();

    return new Response(new ReadableStream({
        start(controller) {
            for (const chunk of chunks) {
                controller.enqueue(encoder.encode(chunk));
            }
            controller.close();
        },
    }), {status});
};

export interface FetchCall {
    url: string;
    init?: RequestInit;
}

// Installs a fetch stub on the window that answers each call with the next response (or throws it
// when it is an Error) and records every call.
export const stubFetch = (window: TestWindow, ...responses: (Response | Error | (() => Promise<Response>))[]): FetchCall[] => {
    const calls: FetchCall[] = [];

    window.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        calls.push({url: String(input), init});
        const next = responses.shift();

        if (next === undefined) {
            throw new Error(`unexpected fetch ${String(input)}`);
        }

        if (next instanceof Error) {
            throw next;
        }

        return typeof next === 'function' ? next() : next;
    }) as typeof fetch;

    return calls;
};

export const click = (window: TestWindow, target: Element): void => {
    target.dispatchEvent(new window.MouseEvent('click', {bubbles: true, cancelable: true}));
};

export const type = (window: TestWindow, input: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
    input.value = value;
    input.dispatchEvent(new window.Event('input', {bubbles: true}));
};

export const submit = (window: TestWindow, form: HTMLFormElement): void => {
    form.dispatchEvent(new window.Event('submit', {bubbles: true, cancelable: true}));
};
