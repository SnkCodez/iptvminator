/**
 * The app's visible name in runtime text (pages, dialogs, notices). It must
 * equal the `<title>` of apps/web/src/index.html and electron-builder's
 * productName; tools/packaging/electron-package-identity.test.mjs checks it.
 * Internal identifiers (`@iptvnator/*`, `iptvnator://`, `X-IPTVnator-*`
 * headers, IndexedDB names) are protocol and data names and do not use it.
 */
export const APP_DISPLAY_NAME = 'Dialio Player';
