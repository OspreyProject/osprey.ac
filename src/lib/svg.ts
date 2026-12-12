// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// Prepares a raw SVG file for inlining: strips scripting, prefixes its ids (and the url(#id)
// references to them) so several inlined SVGs on one page cannot collide, and turns style
// attributes into presentation attributes.
export const prepareSvg = (svg: string, prefix: string): string =>
    svg
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
        .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/(href|xlink:href)\s*=\s*"\s*javascript:[^"]*"/gi, '')
        .replace(/id="([^"]+)"/g, (_match, id) => `id="${prefix}-${id}"`)
        .replace(/url\(#([^)]+)\)/g, (_match, id) => `url(#${prefix}-${id})`)
        .replace(/style="([^"]*)"/g, (_match, declarations: string) =>
            declarations
                .split(';')
                .map(declaration => declaration.trim())
                .filter(Boolean)
                .map(declaration => {
                    const separator = declaration.indexOf(':');
                    const property = declaration.slice(0, separator).trim();
                    const value = declaration.slice(separator + 1).trim();
                    return `${property}="${value}"`;
                })
                .join(' '));
