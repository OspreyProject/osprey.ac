// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// Node's coverage only measures modules that some test loads, so a new module without a test would
// never count against the 100% thresholds in `npm test`. This keeps every source module paired
// with a test file of the same name.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const src = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const modules = (dir: string): string[] => fs.readdirSync(dir, {withFileTypes: true}).flatMap(entry => {
    const full = path.join(dir, entry.name);

    // The helpers in src/test are used only by tests and have nothing to measure
    if (full === path.join(src, 'test')) {
        return [];
    }

    if (entry.isDirectory()) {
        return modules(full);
    }

    return /\.(ts|mjs|js)$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) && !entry.name.endsWith('.d.ts')
        ? [full]
        : [];
});

test('every source module has a test file', () => {
    const found = modules(src);
    const untested = found
        .filter(file => !fs.existsSync(file.replace(/\.(ts|mjs|js)$/, '.test.ts')))
        .map(file => path.relative(src, file));

    assert.ok(found.length > 0);
    assert.deepEqual(untested, []);
});
