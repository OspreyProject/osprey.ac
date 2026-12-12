// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// The canonical URL of a page: its explicit canonical path when given, otherwise the path it is served at
export const canonicalUrl = (canonicalPath: string | undefined, pathname: string, site: URL | undefined): URL =>
    new URL(canonicalPath ?? pathname, site);

// The site-wide JSON-LD graph (website and organization), followed by the page's own graph nodes
export const siteSchema = (schema?: object) => ({
    '@context': 'https://schema.org',
    '@graph': [
        {
            '@type': 'WebSite',
            '@id': 'https://osprey.ac/#website',
            url: 'https://osprey.ac/',
            name: 'Osprey',
            alternateName: 'Osprey: Browser Protection',
            publisher: {'@id': 'https://osprey.ac/#project'},
        },
        {
            '@type': 'Organization',
            '@id': 'https://osprey.ac/#project',
            name: 'Osprey Project',
            url: 'https://osprey.ac/',
            logo: 'https://osprey.ac/og-image.png',
            email: 'support@osprey.ac',
            sameAs: ['https://github.com/OspreyProject/Osprey'],
        },
        ...((schema as { '@graph'?: unknown[] })?.['@graph'] ?? []),
    ],
});

// JSON for an inline ld+json script; "<" is escaped so the data can never close the script element
export const jsonLd = (data: unknown): string => JSON.stringify(data).replace(/</g, '\\u003c');
