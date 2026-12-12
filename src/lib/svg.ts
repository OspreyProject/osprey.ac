// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// The elements and attributes a static, self-contained drawing needs. Anything else (scripts,
// event handlers, links, animation, embedded documents, external resources) is refused rather
// than filtered out, since a filter that removes what it recognizes can always be outwitted.
const allowedElements = new Set([
    'svg', 'g', 'defs', 'title', 'desc', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
    'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask',
]);

const allowedAttributes = new Set([
    'xmlns', 'version', 'id', 'class', 'viewBox', 'preserveAspectRatio', 'width', 'height', 'x', 'y',
    'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'd', 'points', 'transform',
    'gradientTransform', 'gradientUnits', 'spreadMethod', 'offset', 'stop-color', 'stop-opacity',
    'fill', 'fill-opacity', 'fill-rule', 'clip-rule', 'clip-path', 'clipPathUnits', 'mask', 'maskUnits',
    'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray',
    'stroke-dashoffset', 'stroke-opacity', 'opacity', 'isolation', 'mix-blend-mode', 'style',
]);

// A tag, with quoted attribute values allowed to contain ">"
const tagPattern = /<(\/?)([^\s/>]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;

// One attribute in the only form accepted: a name and a double-quoted value
const attributePattern = /\s+([^\s=/>"']+)="([^"]*)"/g;

// Throws unless every tag, attribute, and value of the SVG is on the allowlists above.
function assertStaticSvg(svg: string): void {
    const refuse = (reason: string): never => {
        throw new Error(`Refusing to inline an SVG with ${reason}`);
    };

    const text = svg.replace(tagPattern, (_tag, closing: string, element: string, body: string) => {
        if (!allowedElements.has(element)) {
            refuse(`a <${element}> element`);
        }

        const rest = body.replace(attributePattern, (_attribute, name: string, value: string) => {
            if (closing || !allowedAttributes.has(name)) {
                refuse(`a ${name} attribute on <${element}>`);
            }

            // Only references to the SVG's own ids, and no character references that could hide anything
            if (/url\(\s*(?!#)|[&<]/i.test(value)) {
                refuse(`the value ${JSON.stringify(value)} on <${element}>`);
            }
            return '';
        });

        if (!/^\s*\/?$/.test(rest) || closing && rest.trim()) {
            refuse(`unparsed markup ${JSON.stringify(rest.trim())} in <${element}>`);
        }
        return '';
    });

    // Text left between tags may not open anything (comments, doctypes, processing instructions, CDATA)
    if (text.includes('<')) {
        refuse(`unparsed markup ${JSON.stringify(text.slice(text.indexOf('<'), text.indexOf('<') + 40))}`);
    }
}

// Prepares a raw SVG file for inlining: prefixes its ids (and the url(#id) references to them) so
// several inlined SVGs on one page cannot collide, turns style attributes into presentation
// attributes, and then refuses (failing the build) any result that is not a static drawing.
export const prepareSvg = (svg: string, prefix: string): string => {
    const prepared = svg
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

    assertStaticSvg(prepared);
    return prepared;
};
