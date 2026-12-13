# osprey.ac

The Osprey website, a static [Astro](https://astro.build) site hosted on GitHub Pages.

## Run it locally

You need Node.js 22.23.4 or later.

```
npm install
npm run dev
```

## Check your changes

```
npx astro check
npm test
npm audit --audit-level=high
```

`npm test` runs the unit tests and fails if line, branch, or function coverage drops below 100%. Every module in
`src` needs a matching `.test.ts` file. CI runs all three checks on every pull request.

## Build and deploy

Every push to `main` builds and deploys the site, and so does a timer every 30 minutes, which picks up newly flagged
domains for the `/check/<domain>/` result pages. The build reads these settings from repository secrets:

- `SCAN_FEED_URL` and `SCAN_FEED_TOKEN`: the scan feed used to generate the result pages. Without them, the build
  generates no result pages.
- `INDEXNOW_KEY`: used to submit changed pages to IndexNow. The build fails without it.

A local `npm run build` therefore needs `INDEXNOW_KEY` set and submits changed pages to IndexNow, so use
`npm run dev` for local work.

## Security scanning

GitHub runs CodeQL, DevSkim, Dependency Review, Dependabot, and secret scanning on the repository.
