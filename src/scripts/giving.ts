// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// Loads the live lifetime giving total on the giving page. Inlined into giving.astro with
// inlineScript(), so it must stay self-contained.
export function initGiving(window: Window): void {
    const document = window.document;
    const endpoint = 'https://console.osprey.ac/giving';
    const total = document.getElementById('giving-total');
    const detail = document.getElementById('giving-detail');

    if (!total || !detail || !window.fetch) {
        return;
    }

    const money = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD'
    });

    function dayName(period: unknown): string {
        const parts = String(period || '').split('-');

        if (parts.length !== 3) {
            return '';
        }

        const date = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));

        return date.toLocaleDateString('en-US', {
            month: 'long',
            day: 'numeric',
            year: 'numeric',
            timeZone: 'UTC'
        });
    }

    window.fetch(endpoint, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit'
    })
        .then(function (response) {
            if (!response.ok) {
                throw new Error('bad status');
            }
            return response.json();
        })
        .then(function (data) {
            const donated = Number(data.lifetime_donated_cents || 0) / 100;
            const grants = Number(data.grant_count || 0);
            total.textContent = money.format(donated);

            if (grants === 0) {
                detail.textContent = 'The first donation is made once the pledge begins accruing.';
                return;
            }

            detail.textContent = grants + (grants === 1 ? ' donation' : ' donations') + ' to date, the'
                + ' latest covering revenue through ' + dayName(data.last_period) + '.';
        })
        .catch(function () {
            detail.textContent = 'The live figure could not be loaded right now.';
        });
}
