import {defineConfig} from 'astro/config';
import sitemap from '@astrojs/sitemap';
import indexnow from './src/integrations/indexnow.ts';
import {prioritize} from './src/integrations/sitemap-priority.ts';

export default defineConfig({
    // Custom domain on GitHub Pages, so no `base` is needed.
    site: 'https://osprey.ac',
    trailingSlash: 'always',
    build: {
        format: 'directory',
        inlineStylesheets: 'always',
    },
    integrations: [
        sitemap({
            // Ranks each page; see sitemap-priority.ts.
            serialize: prioritize,
        }),
        indexnow({
            key: process.env.INDEXNOW_KEY,
        }),
    ],
});
