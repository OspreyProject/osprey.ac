// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import {parse} from 'tldts';
import {blockingResults, flagSentence, isAuthoritative, providers, stateOf} from '../data/providers.ts';

// The build-time side of the per-domain result pages (/check/<domain>/): which feed records may
// publish a page, and what each page says about itself.

export interface ScanResult {
    url: string;
    host: string;
    primary: string;
    flagged: number;
    total: number;
    results: Record<string, string[]>;
    lastScanned: number;
    firstScanned: number;
}

export interface ScanPage {
    params: {target: string};
    props: {domain: string; record: ScanResult};
}

// Publication gate, tune these if the backend's signal density changes.
// A domain must clear both checks before it is allowed to mint a page.
export const hardPrimary = ['phishing', 'malicious']; // soft "warn" verdicts never earn a page
export const minAuthoritative = 1;                        // one authoritative flag is enough...
export const minCorroborating = 2;                        // ...or two flags from any providers

// Reduces a submitted URL to its registrable domain, or null if it cannot be published.
// The registrable domain is the only part of a URL the submitter cannot freely choose, so it
// is the only value ever allowed into an indexable field. Paths, queries, fragments, ports,
// userinfo, subdomain labels on domains the submitter does not own, raw IPs, and every
// non-ASCII glyph are discarded here and can never reach a slug, title, meta, or schema value.
export function deriveDomain(rawUrl: string): string | null {
    let parsed: URL;

    try {
        parsed = new URL(rawUrl);
    } catch {
        return null;
    }

    if (parsed.protocol !== 'https:') {
        return null;
    }

    // hostname is already IDNA/punycode ASCII from the WHATWG parser, with userinfo and port
    // stripped, so an "osprey.ac@evil.com" spoof resolves to evil.com and a unicode label
    // resolves to its xn-- form rather than the rendered glyphs.
    const host = parsed.hostname.toLowerCase();
    const info = parse(host, {allowPrivateDomains: true});

    if (!info.domain || info.isIp) {
        return null;
    }

    const domain = info.domain.toLowerCase();

    // Publish only when the scanned host is the registrable domain itself (or its www form).
    // A verdict on one subdomain of a shared host such as godaddysites.com or weebly.com must
    // never become a page that condemns the whole platform.
    if (host !== domain && host !== 'www.' + domain) {
        return null;
    }

    // Publish only plain ASCII registrable domains of two or more labels. Anything with a
    // glyph, emoji, space, or stray character never gets here, so there is no free text left
    // to spam into search results.
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain)) {
        return null;
    }
    return domain;
}

// True for an epoch-millisecond number that Date can represent.
export function isValidTimestamp(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value) && !Number.isNaN(new Date(value).getTime());
}

// The provider names currently returning a blocking verdict for this record.
export function flaggingNames(results: Record<string, string[]>): string[] {
    return providers.filter(p => blockingResults.includes(stateOf(results, p.id))).map(p => p.name);
}

// A record may be published only if it is a hard verdict that is corroborated by one
// authoritative provider or two providers of any kind.
export function isEligible(record: ScanResult): boolean {
    if (!hardPrimary.includes(record.primary)) {
        return false;
    }
    return isCorroborated(record);
}

// One authoritative provider, or two providers of any kind, is enough corroboration.
export function isCorroborated(record: ScanResult): boolean {
    const names = flaggingNames(record.results);
    return names.filter(isAuthoritative).length >= minAuthoritative || names.length >= minCorroborating;
}

// Ranks records for the same domain: authoritative flags first, then total flags.
export function corroborationScore(record: ScanResult): number {
    const names = flaggingNames(record.results);
    return names.filter(isAuthoritative).length * 100 + names.length;
}

// Builds one crawlable page per hard-flagged registrable domain. The feed is never trusted to
// have done this filtering: every record is re-derived, re-gated, and de-duplicated here, so a
// dirty or hostile feed still cannot publish anything but a clean, corroborated domain page.
// Any failure degrades to zero pages so the site still builds.
export async function loadScanPages(feedUrl: string | undefined, feedToken: string | undefined,
                                    fetchFeed: typeof fetch = fetch,
                                    log: (message: string) => void = console.log): Promise<ScanPage[]> {
    if (!feedUrl || !feedToken) {
        log('[check] scan feed disabled: SCAN_FEED_URL or SCAN_FEED_TOKEN unset');
        return [];
    }

    let records: ScanResult[] = [];

    try {
        const response = await fetchFeed(feedUrl, {
            headers: {
                'Authorization': `Bearer ${feedToken}`,
                'Accept': 'application/json',
                'User-Agent': 'Mozilla/5.0 (compatible; OspreySiteBuild/1.0; +https://osprey.ac)',
            },
            // A feed that accepts the connection but never answers must not stall the build.
            signal: AbortSignal.timeout(30_000),
        });

        if (!response.ok) {
            const text = (await response.text()).replace(/\s+/g, ' ').slice(0, 300);
            log(`[check] scan feed returned HTTP ${response.status} server=${response.headers.get('server')} `
                + `cf-ray=${response.headers.get('cf-ray')} body=${text}`);
            return [];
        }

        const body = await response.json();
        records = Array.isArray(body?.results) ? body.results : [];
    } catch (error) {
        log(`[check] scan feed fetch failed: ${error instanceof Error ? error.message : String(error)}`);
        return [];
    }

    let derived = 0;
    const best = new Map<string, { domain: string; record: ScanResult; authCount: number }>();

    for (const record of records) {
        if (!record || typeof record.url !== 'string') {
            continue;
        }

        // Timestamps feed Date#toISOString at render time, which throws on an invalid date and
        // would fail the whole build, so a record without usable timestamps is skipped here.
        if (!isValidTimestamp(record.firstScanned) || !isValidTimestamp(record.lastScanned)) {
            continue;
        }

        const domain = deriveDomain(record.url);

        if (!domain) {
            continue;
        }

        derived++;

        if (!isEligible(record)) {
            log(`[check] ${domain} ineligible: primary=${record.primary} `
                + `authoritative=${flaggingNames(record.results).filter(isAuthoritative).length}/${minAuthoritative} `
                + `flags=${flaggingNames(record.results).length}/${minCorroborating}`);
            continue;
        }

        const authCount = corroborationScore(record);
        const current = best.get(domain);

        // One page per domain: keep the best-corroborated record, then the most recent.
        if (!current
            || authCount > current.authCount
            || authCount === current.authCount && record.lastScanned > current.record.lastScanned) {
            best.set(domain, {domain, record, authCount});
        }
    }

    log(`[check] feed records=${records.length} derived=${derived} pages=${best.size}`);

    return Array.from(best.values()).map(({domain, record}) => ({
        params: {target: domain},
        props: {domain, record},
    }));
}

// What a result page says about itself: its path, the URL its checker shows, and its title,
// description and page-specific JSON-LD nodes.
export function scanPageMeta(domain: string, record: ScanResult) {
    const canonicalPath = `/check/${domain}/`;
    const scannedUrl = `https://${domain}/`;

    const title = `Website Safety Check: Is ${domain} safe?`;
    const description = `${flagSentence(record.results, record.primary, domain)} `
        + `See which vendors reported it and when it was last checked.`;

    const schema = {
        '@graph': [
            {
                '@type': 'WebPage',
                '@id': `https://osprey.ac${canonicalPath}#page`,
                url: `https://osprey.ac${canonicalPath}`,
                name: title,
                description,
                datePublished: new Date(record.firstScanned).toISOString(),
                dateModified: new Date(record.lastScanned).toISOString(),
                isPartOf: {'@id': 'https://osprey.ac/#website'},
                about: {'@type': 'Thing', name: domain},
            },
            {
                '@type': 'BreadcrumbList',
                '@id': `https://osprey.ac${canonicalPath}#breadcrumb`,
                itemListElement: [
                    {'@type': 'ListItem', position: 1, name: 'Link checker', item: 'https://osprey.ac/check/'},
                    {'@type': 'ListItem', position: 2, name: domain, item: `https://osprey.ac${canonicalPath}`},
                ],
            },
        ],
    };

    return {canonicalPath, scannedUrl, title, description, schema};
}
