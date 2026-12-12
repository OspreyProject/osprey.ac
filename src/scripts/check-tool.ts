// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

import type {BrowserWindow} from './inline';

type TurnstileWindow = BrowserWindow & {
    onSuccess?: (token: string) => void;
    onExpired?: () => void;
    turnstile?: {reset: () => void};
};

interface StreamEvent {
    type?: string;
    provider?: string;
    result?: string;
    message?: string;
}

interface StoredLookup {
    found?: boolean;
    url?: string;
    total?: number;
    lastScanned?: number;
    results?: Record<string, string[]>;
}

// Drives the website safety checker: Turnstile token handling, the streamed scan, the provider grid,
// the summary verdict, and stored-result deep links. Inlined into CheckTool.astro with inlineScript(),
// so it must stay self-contained.
export function initCheckTool(window: BrowserWindow): void {
    const document = window.document;
    const turnstileWindow = window as TurnstileWindow;

    // Turnstile state
    let captchaToken = '';

    // Expose callbacks globally so the Turnstile iframe can reach them
    turnstileWindow.onSuccess = function (token: string) {
        captchaToken = token;
        const captchaNote = document.getElementById('captcha-note');

        if (captchaNote) {
            captchaNote.hidden = true;
            captchaNote.textContent = '';
        }
    };

    turnstileWindow.onExpired = function () {
        captchaToken = '';
    };

    // The single backend aggregator endpoint. The page never calls the
    // individual provider endpoints directly. The backend verifies the
    // captcha, rate limits, caches, and fans out server side.
    const endpoint = 'https://api.osprey.ac/check';

    const form = document.getElementById('scan-form') as HTMLFormElement;
    const input = document.getElementById('url-input') as HTMLInputElement;
    const button = document.getElementById('scan-button') as HTMLButtonElement;
    const errorEl = document.getElementById('scan-error') as HTMLElement;
    const summary = document.getElementById('summary') as HTMLElement;
    const summaryBadge = document.getElementById('summary-badge') as HTMLElement;
    const summaryBadgeLabel = document.getElementById('summary-badge-label') as HTMLElement;
    const summaryText = document.getElementById('summary-text') as HTMLElement;
    const summaryUrl = document.getElementById('summary-url') as HTMLElement;
    const summaryUrlLabel = document.getElementById('summary-url-label') as HTMLElement;
    const summaryAge = document.getElementById('summary-age') as HTMLElement;
    const summaryAgeLabel = document.getElementById('summary-age-label') as HTMLElement;

    function setSummaryUrl(value: string): void {
        summaryUrl.textContent = value;
        summaryUrl.hidden = false;
        summaryUrlLabel.hidden = false;
    }

    function setSummaryAge(fromMillis: number): void {
        summaryAge.textContent = relativeTime(fromMillis);
        summaryAge.hidden = false;
        summaryAgeLabel.hidden = false;
    }

    function hideSummaryAge(): void {
        summaryAge.hidden = true;
        summaryAgeLabel.hidden = true;
    }

    const captchaNote = document.getElementById('captcha-note') as HTMLElement;
    const results = document.getElementById('results') as HTMLElement;
    const disclaimer = document.getElementById('disclaimer') as HTMLElement;
    const cards = new Map<string, Element>();

    document.querySelectorAll('.provider-card').forEach(function (card) {
        cards.set(card.getAttribute('data-provider') as string, card);
    });

    // How each provider result string maps to a visible state. These
    // strings match OspreyProtectionResult in the client.
    const states: Record<string, {label: string; tone: string}> = {
        waiting: {label: 'Waiting', tone: 'waiting'},
        allowed: {label: 'Safe', tone: 'safe'},
        known_safe: {label: 'Safe', tone: 'safe'},
        phishing: {label: 'Phishing', tone: 'danger'},
        malicious: {label: 'Malicious', tone: 'danger'},
        suspicious: {label: 'Suspicious', tone: 'warn'},
        newly_registered: {label: 'Newly Registered', tone: 'warn'},
        dynamic_dns: {label: 'Dynamic DNS', tone: 'warn'},
        failed: {label: 'Unavailable', tone: 'muted'},
        idle: {label: 'Idle', tone: 'idle'},
    };

    // Own-property check, so inherited keys such as "constructor" are never treated as states
    function hasState(value: unknown): value is string {
        return typeof value === 'string' && Object.prototype.hasOwnProperty.call(states, value);
    }

    const blocking = new Set(['phishing', 'malicious', 'suspicious', 'newly_registered', 'dynamic_dns']);

    // Providers that warrant an "Unsafe" verdict on their own. If a single provider outside
    // this set is the only one to flag a URL, the summary is downgraded to "Caution" instead
    function normalizeName(value: string): string {
        return value.replace(/[^a-z0-9]/gi, '').toLowerCase();
    }

    const authoritative = new Set([
        'AlphaMountain',
        'Artists Against 419',
        'OpenPhish',
        'SinkingYachts',
        'Validin',
    ].map(normalizeName));

    const alphaMountain = normalizeName('AlphaMountain');

    // Callers pass only ids of cards on the page (stream results are filtered by cards.has)
    function providerName(id: string): string {
        const el = (cards.get(id) as Element).querySelector('.provider-name');
        return el ? (el.textContent as string).trim() : '';
    }

    let scanning = false;
    let forceNext = false;

    // The normalized URL whose stored result is on screen. Only a rescan of that URL is forced
    let storedUrl = '';

    // Bumped when a scan starts, so a stored-result lookup that answers late never paints over it
    let lookupGeneration = 0;

    // Set when the stream reports an error, so an empty flag list is not read as a clean verdict
    let incomplete = false;

    // Providers that returned a real verdict, as opposed to waiting, idle, or unavailable
    function answeredCount(): number {
        let count = 0;

        cards.forEach(function (card) {
            const state = card.getAttribute('data-state');

            if (state && state !== 'failed' && state !== 'waiting' && state !== 'idle') {
                count++;
            }
        });
        return count;
    }

    function showCaptchaNote(message: string): void {
        captchaNote.textContent = message;
        captchaNote.hidden = false;
    }

    // Callers pass normalizedInput(), which always starts with http:// or https://
    function looksLikeUrl(value: string): boolean {
        let parsed;

        try {
            parsed = new URL(value);
        } catch {
            return false;
        }

        const host = parsed.hostname.toLowerCase();

        if (!host || host.indexOf('.') === -1) {
            return false;
        }

        // Reject local and private hosts the same way the client does
        if (host === 'localhost' || host.endsWith('.local')) { // DevSkim: ignore DS162092 (refuses local hosts)
            return false;
        }

        if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
            const p = host.split('.').map(Number);

            if (p[0] === 10 || p[0] === 127 || p[0] === 0 ||
                p[0] === 169 && p[1] === 254 ||
                p[0] === 172 && p[1] >= 16 && p[1] <= 31 ||
                p[0] === 192 && p[1] === 168) {
                return false;
            }
        }
        return true;
    }

    function normalizedInput(): string {
        let value = input.value.trim();

        if (!value) {
            return '';
        }

        // Allow bare domains by assuming https, matching common scanners
        if (!/^https?:\/\//i.test(value)) {
            value = 'https://' + value;
        }
        return value;
    }

    function refreshButton(): void {
        // The button is enabled once the URL is valid. The captcha token is
        // enforced at submit time so a slow or blocked widget never leaves the
        // button permanently greyed out with no explanation.
        button.disabled = scanning || !looksLikeUrl(normalizedInput());
    }

    function showError(message: string): void {
        errorEl.textContent = message;
        errorEl.hidden = false;
    }

    function clearError(): void {
        errorEl.hidden = true;
        errorEl.textContent = '';
    }

    // Callers pass only ids taken from cards, and only known states (results are checked with hasState first)
    function setCardState(id: string, state: string): void {
        const card = cards.get(id) as Element;
        const info = states[state];
        card.setAttribute('data-state', state);
        card.setAttribute('data-tone', info.tone);
        const label = card.querySelector('.status-label');

        if (label) {
            label.textContent = info.label;
        }
    }

    function resetGrid(): void {
        cards.forEach(function (_card, id) {
            setCardState(id, 'waiting');
        });
    }

    function updateSummary(flaggedIds: string[], total: number, finished: boolean): void {
        summary.hidden = false;
        const flagged = flaggedIds.length;

        if (!finished) {
            summaryBadgeLabel.textContent = 'Scanning';
            summaryBadge.setAttribute('data-tone', 'waiting');
            summaryText.textContent = 'Scanning ' + total + ' security providers';
            return;
        }

        if (flagged > 0) {
            const only = flaggedIds[0];

            // A single flag from a non-authoritative provider is a soft signal
            let caution = flagged === 1 && !authoritative.has(normalizeName(providerName(only)));

            // AlphaMountain alone counts as soft when its verdict would not render red
            // (every card state is set through setCardState, so it is always a known state)
            if (!caution && flagged === 1 && normalizeName(providerName(only)) === alphaMountain) {
                caution = states[(cards.get(only) as Element).getAttribute('data-state') as string].tone !== 'danger';
            }

            if (caution) {
                summaryBadgeLabel.textContent = 'Caution';
                summaryBadge.setAttribute('data-tone', 'warn');
            } else {
                summaryBadgeLabel.textContent = 'Unsafe';
                summaryBadge.setAttribute('data-tone', 'danger');
            }

            summaryText.textContent = flagged === 1
                ? '1 provider flagged this URL'
                : flagged + ' providers flagged this URL';
        } else if (incomplete || answeredCount() === 0) {
            // Nothing was flagged, but the scan did not complete or no provider answered,
            // so a clean verdict would be unfounded
            summaryBadgeLabel.textContent = 'Unavailable';
            summaryBadge.setAttribute('data-tone', 'muted');
            summaryText.textContent = incomplete && answeredCount() > 0
                ? 'The scan did not complete, so this URL could not be confirmed safe'
                : 'No providers could check this URL';
        } else {
            summaryBadgeLabel.textContent = 'Safe';
            summaryBadge.setAttribute('data-tone', 'safe');
            summaryText.textContent = 'No providers flagged this URL';
        }
    }

    function endScan(): void {
        scanning = false;
        button.textContent = 'Scan';
        refreshButton();
    }

    function handleResult(providerId: string, result: unknown, seen: Set<string>): void {
        const state = hasState(result) ? result : 'failed';
        setCardState(providerId, state);
        seen.add(providerId);
    }

    async function readStream(response: Response, total: number, seen: Set<string>): Promise<string[]> {
        const reader = (response.body as ReadableStream<Uint8Array>).getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        const flaggedIds = new Set<string>();

        function handleLine(rawLine: string): void {
            const line = rawLine.trim();

            if (!line) {
                return;
            }

            let event: StreamEvent;

            try {
                event = JSON.parse(line);
            } catch {
                return;
            }

            if (event.type === 'result') {
                // The proxy also runs providers this page does not list; their results have no card
                // and must not count toward the summary either
                if (!cards.has(event.provider as string)) {
                    return;
                }

                const provider = event.provider as string;
                handleResult(provider, event.result, seen);

                if (blocking.has(event.result as string)) {
                    flaggedIds.add(provider);
                }

                updateSummary(Array.from(flaggedIds), total, false);
            } else if (event.type === 'error') {
                incomplete = true;
                showError(event.message || 'The scan could not be completed.');
            }
        }

        while (true) {
            const chunk = await reader.read();

            if (chunk.done) {
                break;
            }

            buffer += decoder.decode(chunk.value, {stream: true});
            let newline = buffer.indexOf('\n');

            while (newline !== -1) {
                const line = buffer.slice(0, newline);
                buffer = buffer.slice(newline + 1);
                newline = buffer.indexOf('\n');
                handleLine(line);
            }
        }

        // Flush the decoder and handle a final event that has no trailing newline
        buffer += decoder.decode();
        handleLine(buffer);
        return Array.from(flaggedIds);
    }

    async function runScan(url: string, force: boolean): Promise<void> {
        const response = await window.fetch(endpoint, {
            method: 'POST',
            headers: {'Content-Type': 'application/json', 'Accept': 'application/x-ndjson'},
            body: JSON.stringify({url: url, token: captchaToken, force: force === true}),
        });

        if (response.status === 429) {
            throw new Error('Too many scans from your network. Please wait a moment and try again.');
        }

        if (response.status === 403) {
            throw new Error('The captcha could not be verified. Please solve it again.');
        }

        if (response.status === 400) {
            throw new Error('That URL could not be scanned. Check the address and try again.');
        }

        if (!response.ok || !response.body) {
            throw new Error('The scan service is unavailable right now. Please try again later.');
        }

        const total = cards.size;
        const seen = new Set<string>();
        incomplete = false;
        const flagged = await readStream(response, total, seen);

        // Any provider that never reported is shown as unavailable
        cards.forEach(function (_card, id) {
            if (!seen.has(id)) {
                setCardState(id, 'failed');
            }
        });

        updateSummary(flagged, total, true);
    }

    input.addEventListener('input', function () {
        clearError();
        refreshButton();

        // A stored result offers "Scan again" for its own URL only. Editing to another URL turns
        // it back into a normal (cacheable) scan; editing back restores the forced rescan
        if (storedUrl && !scanning) {
            forceNext = normalizedInput() === storedUrl;
            button.textContent = forceNext ? 'Scan again' : 'Scan';
        }
    });

    form.addEventListener('submit', async function (event) {
        event.preventDefault();

        if (scanning) {
            return;
        }

        const url = normalizedInput();

        if (!looksLikeUrl(url)) {
            showError('Enter a full http or https URL, for example https://example.com');
            return;
        }

        // Verify the captcha token is present, throw the captcha note if not.
        if (!captchaToken) {
            showCaptchaNote('Please wait a moment before scanning this URL.');
            return;
        }

        clearError();

        scanning = true;

        // A stored-result lookup still in flight is now stale: a live scan owns the grid from here
        lookupGeneration++;
        button.disabled = true;
        button.textContent = 'Scanning';
        input.value = url;
        setSummaryUrl(url);
        hideSummaryAge();

        results.hidden = false;
        disclaimer.hidden = false;

        resetGrid();
        updateSummary([], cards.size, false);

        try {
            await runScan(url, forceNext);
            setSummaryAge(Date.now());
        } catch (err) {
            showError(err && (err as Error).message ? (err as Error).message : 'The scan could not be completed.');
            summary.hidden = true;

            cards.forEach(function (card, id) {
                if (card.getAttribute('data-state') === 'waiting') {
                    setCardState(id, 'idle');
                }
            });
        } finally {
            forceNext = false;
            storedUrl = '';
            endScan();

            // Reset the token state and the widget for subsequent scans
            captchaToken = '';
            if (turnstileWindow.turnstile) {
                turnstileWindow.turnstile.reset();
            }
        }
    });

    // Deep-link support. When the page is opened as /check/?url=..., look up any stored result
    // for that URL and render it without scanning, then offer a fresh scan. A query-string view
    // is canonicalised to /check/ and marked noindex so only the clean tool page and the static
    // per-URL pages are ever indexed.
    const resultEndpoint = 'https://api.osprey.ac/result';

    function relativeTime(fromMillis: number): string {
        const seconds = Math.max(1, Math.round((Date.now() - fromMillis) / 1000));

        const units: [string, number][] = [
            ['year', 31536000],
            ['month', 2592000],
            ['day', 86400],
            ['hour', 3600],
            ['minute', 60],
        ];

        for (const [name, size] of units) {
            const value = Math.floor(seconds / size);

            if (value >= 1) {
                return value === 1 ? 'a ' + name + ' ago' : value + ' ' + name + 's ago';
            }
        }
        return 'Just now';
    }

    function setNoindex(): void {
        const canonical = document.querySelector('link[rel="canonical"]');

        if (canonical) {
            canonical.setAttribute('href', 'https://osprey.ac/check/');
        }

        let robots = document.querySelector('meta[name="robots"]');

        if (!robots) {
            robots = document.createElement('meta');
            robots.setAttribute('name', 'robots');
            document.head.appendChild(robots);
        }

        robots.setAttribute('content', 'noindex, follow');
    }

    function renderStored(data: StoredLookup, requestedUrl: string): void {
        const total = data.total || cards.size;
        const flaggedIds: string[] = [];

        cards.forEach(function (_card, id) {
            const values = data.results && data.results[id];
            const state = values && values.length && hasState(values[0]) ? values[0] : 'failed';
            setCardState(id, state);

            if (blocking.has(state)) {
                flaggedIds.push(id);
            }
        });

        results.hidden = false;
        disclaimer.hidden = false;
        updateSummary(flaggedIds, total, true);

        setSummaryUrl(data.url || input.value);

        if (data.lastScanned) {
            setSummaryAge(data.lastScanned);
        }

        // Offer a fresh scan of the same URL. The forced scan still requires a captcha.
        storedUrl = requestedUrl;
        forceNext = true;
        button.textContent = 'Scan again';
    }

    async function preloadFromQuery(): Promise<void> {
        const target = new URLSearchParams(window.location.search).get('url');

        if (!target) {
            return;
        }

        setNoindex();
        input.value = target;
        refreshButton();

        const generation = lookupGeneration;
        const requestedUrl = normalizedInput();

        try {
            const response = await window.fetch(resultEndpoint + '?url=' + encodeURIComponent(target), {
                headers: {'Accept': 'application/json'},
            });

            if (!response.ok) {
                return;
            }

            const data: StoredLookup | null = await response.json();

            // Drop the stored result if a scan started while it loaded (it would overwrite live or
            // fresher verdicts) or the user has since typed a different URL (it would describe a URL
            // that is no longer in the box and arm a forced rescan for the wrong one)
            if (generation !== lookupGeneration || scanning || normalizedInput() !== requestedUrl) {
                return;
            }

            if (data && data.found) {
                renderStored(data, requestedUrl);
            }
        } catch {
            // A lookup failure is non-fatal: the form stays ready for a manual scan.
        }
    }

    // A pre-rendered result page ships its scan age as an absolute date so it is readable
    // without scripting. Once loaded, restate it as a relative time to match the live tool.
    if (summaryAge.dataset.scanned) {
        summaryAge.textContent = relativeTime(Number(summaryAge.dataset.scanned));
    }

    preloadFromQuery();
    refreshButton();
}
