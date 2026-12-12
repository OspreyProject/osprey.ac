// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// Submits new and changed pages to IndexNow after each build. It replaces astro-indexnow, which
// strips the trailing slash from every submitted URL, so it reported https://osprey.ac/pricing
// while the site serves (and declares canonical) https://osprey.ac/pricing/ and GitHub Pages
// answers the slashless form with a 301. The cache file name and format are unchanged, so the
// deploy workflow keeps committing the same file; entries cached under the old slashless URLs
// no longer match and are submitted once more at their canonical URLs.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import type {AstroIntegration, AstroIntegrationLogger} from 'astro';

const ENDPOINT = 'https://api.indexnow.org/indexnow';
const CACHE_FILENAME = '.astro-indexnow-cache.json';

// IndexNow accepts at most 10,000 URLs per request
const BATCH_SIZE = 10_000;

const RETRY_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 1000;
const RETRY_MAX_DELAY_MS = 8000;

type Cache = Record<string, string>;

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const hashFile = (file: string): string =>
    `sha256:${crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')}`;

// Reads the versioned cache, or the flat map older versions wrote; anything else starts empty
const loadCache = (file: string, logger: AstroIntegrationLogger): Cache => {
    if (!fs.existsSync(file)) {
        return {};
    }

    try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));

        if (parsed && typeof parsed === 'object' && parsed.version === 1
            && parsed.entries && typeof parsed.entries === 'object') {
            return parsed.entries;
        }

        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        logger.warn('cache file unreadable, resetting');
        return {};
    }
};

const saveCache = (file: string, entries: Cache) => {
    fs.writeFileSync(file, JSON.stringify({version: 1, entries}, null, 2), 'utf8');
};

// Maps each built index.html to its page URL, keeping the trailing slash the site uses
// (trailingSlash: 'always' with directory output)
const pageUrls = (outDir: string, site: string): Map<string, string> => {
    const pages = new Map<string, string>();

    const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
            const full = path.join(dir, entry.name);

            if (entry.isDirectory()) {
                walk(full);
            } else if (entry.isFile() && entry.name === 'index.html') {
                const relative = path.relative(outDir, dir).split(path.sep).join('/');
                pages.set(new URL(relative ? `${relative}/` : '', `${site}/`).toString(), full);
            }
        }
    };

    walk(outDir);
    return pages;
};

const retryDelay = (attempt: number) =>
    Math.min(RETRY_BASE_DELAY_MS * 2 ** (attempt - 1), RETRY_MAX_DELAY_MS) + Math.floor(Math.random() * 250);

// One submission attempt: true when accepted, false when refused for good (already logged), or the
// reason for a failure worth retrying (a rate limit, a server error, or a network failure)
const attemptSubmit = async (site: string, key: string, urlList: string[],
                             logger: AstroIntegrationLogger): Promise<boolean | string> => {
    try {
        const response = await fetch(ENDPOINT, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({host: new URL(site).host, key, keyLocation: `${site}/${key}.txt`, urlList}),
        });

        if (response.ok) {
            return true;
        }

        if (response.status !== 429 && response.status < 500) {
            logger.warn(`submission failed (${response.status})`);
            return false;
        }

        return String(response.status);
    } catch {
        return 'network error';
    }
};

// Retries rate limits, server errors, and network failures; any other status fails at once
const submitBatch = async (site: string, key: string, urlList: string[], logger: AstroIntegrationLogger): Promise<boolean> => {
    for (let attempt = 1; attempt < RETRY_ATTEMPTS; attempt++) {
        const outcome = await attemptSubmit(site, key, urlList, logger);

        if (typeof outcome === 'boolean') {
            return outcome;
        }

        const delay = retryDelay(attempt);
        logger.warn(`submission attempt ${attempt} failed (${outcome}), retrying in ${delay}ms`);
        await sleep(delay);
    }

    const outcome = await attemptSubmit(site, key, urlList, logger);

    if (typeof outcome === 'boolean') {
        return outcome;
    }

    logger.warn(`submission failed (${outcome})`);
    return false;
};

export default function indexNow(options: {key: string | undefined}): AstroIntegration {
    let site = '';
    let cacheFile = '';

    return {
        name: 'osprey-indexnow',
        hooks: {
            'astro:config:setup': ({config}) => {
                site = config.site ? config.site.replace(/\/+$/, '') : '';
                cacheFile = path.join(fileURLToPath(config.root), CACHE_FILENAME);
            },

            'astro:build:done': async ({dir, logger}) => {
                if (!options.key) {
                    throw new Error('[osprey-indexnow] Missing IndexNow key');
                }

                if (!site) {
                    throw new Error('[osprey-indexnow] Missing site URL');
                }

                const previous = loadCache(cacheFile, logger);
                const next: Cache = {};
                const changed: string[] = [];

                for (const [url, file] of pageUrls(fileURLToPath(dir), site)) {
                    next[url] = hashFile(file);

                    if (previous[url] !== next[url]) {
                        changed.push(url);
                    }
                }

                if (changed.length === 0) {
                    logger.info('no changed URLs detected, skipping submission');
                    saveCache(cacheFile, next);
                    return;
                }

                logger.info(`submitting ${changed.length} of ${Object.keys(next).length} URL(s)`);
                let allSucceeded = true;

                for (let i = 0; i < changed.length; i += BATCH_SIZE) {
                    if (!await submitBatch(site, options.key, changed.slice(i, i + BATCH_SIZE), logger)) {
                        allSucceeded = false;
                    }
                }

                // Keeping the old cache makes the next build submit the same pages again
                if (!allSucceeded) {
                    logger.warn('cache left unchanged because one or more submissions failed');
                    return;
                }

                saveCache(cacheFile, next);
                logger.info('IndexNow submission complete');
            },
        },
    };
}
