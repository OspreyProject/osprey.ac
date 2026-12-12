// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// Runs the IndexNow integration exactly as astro.config.mjs configures it, against a fake build
// output in a temporary folder, with fetch stubbed so nothing reaches api.indexnow.org.

import {test, beforeEach, afterEach} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

interface Submission {
    host: string;
    key: string;
    keyLocation: string;
    urlList: string[];
}

type Hook = (params: Record<string, unknown>) => unknown;

const logger = {info() {}, warn() {}, debug() {}, error() {}};
const originalFetch = globalThis.fetch;
const originalCwd = process.cwd();
const cacheName = '.astro-indexnow-cache.json';

let root = '';
let dist = '';
let submissions: Submission[] = [];
let status = 200;

const writePage = (relative: string) => {
    const file = path.join(dist, relative, 'index.html');
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, `<html>${relative}</html>`);
};

// A cache that was never saved is either missing or a bare {} rather than the versioned shape.
const readCache = (): Record<string, string> => {
    const file = path.join(root, cacheName);

    if (!fs.existsSync(file)) {
        return {};
    }

    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed.entries ?? parsed;
};

// Imports the real site config from inside the temporary folder, so an integration that resolves
// its cache from the working directory writes there instead of over the repository's cache.
const build = async () => {
    process.chdir(root);
    const config = (await import(`../../astro.config.mjs?run=${Math.random()}`)).default;
    const integration = config.integrations.find((item: {name: string}) => /indexnow/i.test(item.name));
    assert.ok(integration, 'astro.config.mjs registers an IndexNow integration');
    const hooks = integration.hooks as Record<string, Hook>;
    await hooks['astro:config:setup']({config: {site: config.site, root: pathToFileURL(root + path.sep)}, logger});
    await hooks['astro:build:done']({dir: pathToFileURL(dist + path.sep), logger});
};

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'osprey-indexnow-'));
    dist = path.join(root, 'dist');
    submissions = [];
    status = 200;
    process.env.INDEXNOW_KEY = 'test-key';
    writePage('');
    writePage('pricing');
    writePage('check/example.com');

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
        submissions.push(JSON.parse(String(init?.body)));
        return new Response(null, {status});
    }) as typeof fetch;
});

afterEach(() => {
    globalThis.fetch = originalFetch;
    process.chdir(originalCwd);
    fs.rmSync(root, {recursive: true, force: true});
});

test('submits each page at its canonical trailing-slash URL', async () => {
    await build();

    assert.equal(submissions.length, 1);
    assert.deepEqual([...submissions[0].urlList].sort(), [
        'https://osprey.ac/',
        'https://osprey.ac/check/example.com/',
        'https://osprey.ac/pricing/',
    ]);
    assert.equal(submissions[0].host, 'osprey.ac');
    assert.equal(submissions[0].key, 'test-key');
    assert.equal(submissions[0].keyLocation, 'https://osprey.ac/test-key.txt');
    assert.deepEqual(Object.keys(readCache()).sort(), [...submissions[0].urlList].sort());
});

test('skips submission when no page changed since the cached build', async () => {
    await build();
    submissions = [];
    await build();

    assert.equal(submissions.length, 0);
});

test('resubmits only the pages whose output changed', async () => {
    await build();
    submissions = [];
    fs.writeFileSync(path.join(dist, 'pricing', 'index.html'), '<html>new pricing</html>');
    await build();

    assert.deepEqual(submissions.map(s => s.urlList), [['https://osprey.ac/pricing/']]);
});

test('resubmits pages cached under the old slashless URLs at their canonical URLs', async () => {
    fs.writeFileSync(path.join(root, cacheName), JSON.stringify({
        version: 1,
        entries: {'https://osprey.ac/check/example.com': 'sha256:old', 'https://osprey.ac/pricing': 'sha256:old'},
    }));
    await build();

    assert.ok(submissions[0].urlList.includes('https://osprey.ac/check/example.com/'));
    assert.ok(!Object.keys(readCache()).some(url => !url.endsWith('/')), 'no slashless URL stays in the cache');
});

test('leaves the cache unchanged when IndexNow rejects the submission', async () => {
    status = 400;
    await build();

    assert.equal(submissions.length, 1);
    assert.deepEqual(readCache(), {});
});
