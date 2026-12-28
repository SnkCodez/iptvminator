#!/usr/bin/env node
/**
 * Leaving Settings on the TV, with the remote, at 1280×720 and 960×540.
 * Settings save themselves, so leaving them never asks anything:
 *
 *   Settings › Appearance, OK on Light, Back at once    Settings close with no dialog, and the
 *                                                       remote's focus is not left in an overlay
 *   reopen Appearance                                   Light is still applied (saved by itself)
 *   Settings › EPG                                      no guide source rows exist on the TV (they
 *                                                       need the desktop app), so the unfinished-row
 *                                                       question can never show here
 *   type 30 in the guide offset, Back at once           no dialog; reopened, 30 is kept (written
 *                                                       on the way out)
 *
 * Usage: node tests/tv-settings-leave.mjs [--url http://127.0.0.1:43330]
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const args = process.argv.slice(2);
const opt = (name, def) => {
    const i = args.indexOf(name);
    return i === -1 ? def : args[i + 1];
};
const URL_ = opt('--url', 'http://127.0.0.1:43330');

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}

/** Opens a Settings page and waits for the remote shell and the form. */
async function openSettings(page, section) {
    await page.goto(URL_ + '/workspace/settings/' + section, {
        waitUntil: 'networkidle',
    });
    await page.waitForFunction(
        () =>
            !!window.__tvShell &&
            !!document.querySelector('form[data-settings-saved]')
    );
    await page.waitForTimeout(1200);
}

/** The remote's Back, then what is on screen. */
async function back(page) {
    await page.evaluate(() => window.__tvShell.back());
    await page.waitForTimeout(1200);
    return page.evaluate(() => ({
        path: location.pathname,
        dialog: !!document.querySelector(
            'mat-dialog-container, [role="dialog"], [role="alertdialog"]'
        ),
        focusInOverlay: !!document.activeElement?.closest(
            '.cdk-overlay-container'
        ),
    }));
}

const browser = await chromium.launch();
for (const [width, height] of [
    [1280, 720],
    [960, 540],
]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({
        viewport: { width, height },
        hasTouch: false,
    });
    await context.addInitScript(() => {
        window.TvShell = { postMessage: () => {} };
        window.iptvnatorAndroidPlaybackEnabled = false;
    });
    const page = await context.newPage();

    await openSettings(page, 'appearance');
    await page
        .locator('[data-test-id="select-theme"] [data-test-id="LIGHT_THEME"]')
        .focus();
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    check(
        (await page.evaluate(() => document.body.dataset.appTheme)) ===
            'light',
        'OK on Light applies it'
    );
    // Back right away, as a user would: nothing asks to save or discard.
    let s = await back(page);
    check(
        !s.path.startsWith('/workspace/settings') && !s.dialog,
        `Back closes Settings with no dialog (path ${s.path}, dialog ${s.dialog})`
    );
    check(!s.focusInOverlay, 'the focus is not left inside an overlay');

    await openSettings(page, 'appearance');
    check(
        (await page.evaluate(() => document.body.dataset.appTheme)) ===
            'light',
        'reopened, Light is still applied (saved by itself)'
    );

    await openSettings(page, 'epg');
    const rows = await page.evaluate(() => ({
        rows: document.querySelectorAll('[data-test-id="epg-source-input"]')
            .length,
        sources: !!document.querySelector('[data-setting-id="epg-sources"]'),
    }));
    check(
        rows.rows === 0 && !rows.sources,
        `no guide source rows on the TV (rows ${rows.rows}, list ${rows.sources})`
    );
    // A typed value with the focus still in its field: Back writes it on the
    // way out and asks nothing (the old leave dialog showed here).
    const offset = page.locator('[data-test-id="epg-offset-minutes"]');
    await offset.focus();
    await offset.fill('30');
    await page.waitForTimeout(150);
    s = await back(page);
    check(
        !s.path.startsWith('/workspace/settings') && !s.dialog,
        `Back with a typed value closes Settings with no dialog (path ${s.path}, dialog ${s.dialog})`
    );
    await openSettings(page, 'epg');
    const kept = await offset.inputValue();
    check(kept === '30', `reopened, the typed offset is kept (${kept})`);
    await context.close();
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
