#!/usr/bin/env node
/**
 * Android TV app, Media3 in the app's language (the TV's own Android may be in another one):
 *
 *   Settings → Language: Spanish     the page is in Spanish (<html lang="es">)
 *   OK on a live channel             playNative carries uiLanguage "es", so Media3's own texts
 *                                    ("Pulsa Atrás otra vez para salir") follow the app
 *   Media3's Up (replaceNative)      the same language
 *   back to English                  the next playNative says "en"
 *
 * The Android side (ui language → strings) is checked by AppLanguageTest (pure Java); the
 * toast itself only on the TV.
 *
 * Usage: node tests/tv-media3-language.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
const PROVIDER = opt('--provider', 'http://127.0.0.1:43331');

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(ms, test) {
    const start = Date.now();
    let value;
    do {
        value = await test();
        if (value) return value;
        await sleep(100);
    } while (Date.now() - start < ms);
    return value;
}

const sent = (page, command) =>
    page.evaluate((command) => window.__shellMessages.filter(([name]) => name === command), command);

async function open(page, path) {
    await page.goto(URL_ + path, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!window.__tvShell && !!document.querySelector('.app-rail a[href]'));
    await page.waitForTimeout(1500);
}

async function addSource(page) {
    await open(page, '/workspace/sources');
    await page.getByRole('button', { name: 'Add Xtream', exact: true }).click();
    const dialog = page.locator('mat-dialog-container');
    await dialog.waitFor();
    for (const [name, value] of [['title', 'Large portal'], ['serverUrl', PROVIDER], ['username', 'many'], ['password', 'pass']]) {
        await dialog.locator(`input[formcontrolname="${name}"]`).fill(value);
    }
    await dialog.getByRole('button', { name: 'Add playlist', exact: true }).click();
    await page.waitForURL(/\/workspace\/xtreams\/[^/]+\//, { timeout: 20000 });
    return new URL(page.url()).pathname.replace(/\/[^/]+$/, '');
}

async function setLanguage(page, code) {
    await open(page, '/workspace/settings/general');
    await page.locator('[data-test-id="select-language"]').click();
    await page.locator(`mat-option[data-test-id="${code}"]`).click();
    await waitFor(5000, async () => (await page.evaluate(() => document.documentElement.lang)) === code);
    // Settings save themselves: let the (zoneless) page paint once, then
    // wait until the language is written.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r))));
    await waitFor(5000, async () =>
        (await page.evaluate(() =>
            document.querySelector('form[data-settings-saved]')?.getAttribute('data-settings-saved'))) === 'true');
}

/** OK on a live channel card; the playNative it sends. */
async function playLive(page, source, label) {
    await open(page, `${source}/live`);
    // The page was loaded again: its messages start empty.
    const before = (await sent(page, 'playNative')).length;
    await page.evaluate((label) => [...document.querySelectorAll('mat-card')]
        .find((e) => e.innerText.includes(label))?.focus(), label);
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
    return waitFor(4000, async () => {
        const all = await sent(page, 'playNative');
        return all.length > before ? all.at(-1) : null;
    });
}

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false, locale: 'en-US' });
    await context.addInitScript(() => {
        window.__shellMessages = [];
        window.TvShell = { postMessage: (message) => window.__shellMessages.push(JSON.parse(message)) };
        window.iptvnatorAndroidPlaybackEnabled = true;
    });
    const page = await context.newPage();
    const source = await addSource(page);

    console.log('1. the app in Spanish, the system in English');
    await setLanguage(page, 'es');
    check((await page.evaluate(() => document.documentElement.lang)) === 'es', 'the page is in Spanish (<html lang="es">)');
    const play = await playLive(page, source, 'Live Group 01 Channel 03');
    check(!!play, 'OK sends the channel to Media3');
    check(play?.[2]?.uiLanguage === 'es', `with the app's language ("${play?.[2]?.uiLanguage}")`);

    console.log('2. Media3\'s Up: the same language');
    await page.waitForTimeout(1000);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('iptvnator:android-channel-step', { detail: { direction: 'up' } })));
    const next = await waitFor(4000, async () => (await sent(page, 'replaceNative')).at(-1));
    check(next?.[2]?.uiLanguage === 'es', `replaceNative too ("${next?.[2]?.uiLanguage}")`);

    console.log('3. back to English');
    await page.evaluate((id) => window.dispatchEvent(new CustomEvent('iptvnator:android-playback-result', {
        detail: { id, result: { started: true, playedMs: 2000, positionMs: 0, durationMs: 0 } },
    })), play?.[1]);
    await setLanguage(page, 'en');
    const again = await playLive(page, source, 'Live Group 01 Channel 05');
    check(again?.[2]?.uiLanguage === 'en', `the next channel says "en" ("${again?.[2]?.uiLanguage}")`);
    await context.close();
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
