// Copyright (C) 2026 Osprey Project LLC (https://osprey.ac) All rights reserved.
// This software is not licensed for redistribution or self-hosting.

// Turns a self-contained browser function into the body of an inline <script>, so the page still
// ships an inline script (same timing, no extra request) while the function itself lives in a
// module that unit tests can import and measure. The function must not reference anything outside
// its own body except the window it is given and standard browser globals; each script's test
// runs this output in a fresh window to prove it.
export type BrowserWindow = Window & typeof globalThis;

export const inlineScript = (fn: (window: BrowserWindow) => void): string =>
    `(${fn.toString()})(window);`;
