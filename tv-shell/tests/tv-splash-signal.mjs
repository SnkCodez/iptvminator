#!/usr/bin/env node
/**
 * The start screen signal (theme step C, commit 4a) on the TV, at 1280×720
 * and 960×540. The shell adds tvshell/splash-signal.js to the page; it tells
 * Android ["splashShown"] so the native «Cargando» screen can go early, but
 * only once the page's own start screen can really be seen:
 *
 *   a few times                 5 messages, 200 ms apart (Android drops one
 *                               that comes before it shows the new page)
 *   after the scene             the scene image (held back here) has arrived
 *   after the fonts             both start screen fonts (held back longer
 *                               still) have arrived and are loaded
 *   while it is up              #initial-splash is still in the page
 *   every scene                 night, day and the still one (reduced motion)
 *
 * Android then waits for the WebView to confirm a drawn frame (EarlySplash,
 * 1 s at most); that half is checked by EarlySplashTest.
 *
 * Uses no provider: nothing here opens a playlist.
 *
 * Usage: node tests/tv-splash-signal.mjs [--url http://127.0.0.1:43330]
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const args = process.argv.slice(2);
const opt = (name, def) => {
    const i = args.indexOf(name);
    return i === -1 ? def : args[i + 1];
};
const URL_ = opt('--url', 'http://127.0.0.1:43330');
const SCENE_DELAY_MS = 600;
// The fonts later than the scene, so waiting for the scene alone is not enough.
const FONT_DELAY_MS = 1000;
// The Day/Night copy's key, read from its only definition (app-splash-scene.ts).
const SCENE_KEY = /SPLASH_SCENE_STORAGE_KEY = '([^']+)'/.exec(
    readFileSync(
        new URL('../../apps/web/src/app/app-splash-scene.ts', import.meta.url),
        'utf8'
    )
)[1];

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}

async function run(browser, { width, height, label, day, calm }) {
    const context = await browser.newContext({
        viewport: { width, height },
        reducedMotion: calm ? 'reduce' : 'no-preference',
        hasTouch: false,
    });
    await context.addInitScript(
        ([d, key]) => {
            if (d) localStorage.setItem(key, 'day');
            else localStorage.removeItem(key);
            const sent = [];
            window.__sent = sent;
            window.TvShell = {
                postMessage(m) {
                    if (m !== '["splashShown"]') return;
                    const entries = performance.getEntriesByType('resource');
                    const scene = entries.find((e) =>
                        e.name.includes('/assets/splash/splash-')
                    );
                    const fonts = entries.filter((e) =>
                        e.name.includes('/assets/fonts/')
                    );
                    sent.push({
                        at: performance.now(),
                        sceneEnd: scene ? scene.responseEnd : null,
                        fontFiles: fonts.length,
                        fontsEnd: Math.max(
                            0,
                            ...fonts.map((e) => e.responseEnd)
                        ),
                        scene: scene
                            ? scene.name.replace(/^.*\/assets/, 'assets')
                            : null,
                        fonts:
                            document.fonts.check('16px VT323') &&
                            document.fonts.check('16px "Press Start 2P"'),
                        splash: !!document.getElementById('initial-splash'),
                    });
                },
            };
        },
        [day, SCENE_KEY]
    );
    // The scene arrives late, as on a slow box: the signal must wait for it.
    await context.route(
        /\/assets\/splash\/splash-(day|night)\.svg/,
        async (route) => {
            await new Promise((r) => setTimeout(r, SCENE_DELAY_MS));
            await route.continue();
        }
    );
    await context.route(/\/assets\/fonts\/.*\.woff2$/, async (route) => {
        await new Promise((r) => setTimeout(r, FONT_DELAY_MS));
        await route.continue();
    });
    // And the app code later still, so the start screen is up when the scene
    // and fonts arrive (main-<hash>.js in production, main.js otherwise).
    await context.route(/\/main(-[^/]*)?\.js$/, async (route) => {
        await new Promise((r) => setTimeout(r, FONT_DELAY_MS + 1500));
        await route.continue();
    });
    const page = await context.newPage();
    await page.goto(URL_ + '/', { waitUntil: 'commit' });
    // Until the app is up, then a little more for a send after it (wrong).
    await page.waitForFunction(
        () => !document.getElementById('initial-splash'),
        null,
        { timeout: 30000 }
    );
    await page.waitForTimeout(500);
    const sent = await page.evaluate(() => window.__sent);
    await context.close();

    // The app code arrives well after the 5 sends (≈ 1 s + 4 × 200 ms).
    check(sent.length === 5, `${label}: sent 5 times (${sent.length})`);
    const gaps = sent.slice(1).map((m, i) => m.at - sent[i].at);
    check(
        gaps.every((g) => g >= 150 && g <= 600),
        `${label}: about 200 ms apart (${gaps.map(Math.round).join(', ')} ms)`
    );
    check(
        sent.every((m) => m.splash),
        `${label}: every send while the start screen is up`
    );
    const s = sent[0];
    if (!s) return;
    const want = `assets/splash/splash-${day ? 'day' : 'night'}.svg${calm ? '#s' : ''}`;
    check(
        s.scene === want,
        `${label}: the scene shown is ${want} (${s.scene})`
    );
    check(
        s.sceneEnd !== null && s.sceneEnd <= s.at,
        `${label}: sent after the scene arrived (${Math.round(s.sceneEnd)} ≤ ${Math.round(s.at)} ms)`
    );
    check(
        s.fontFiles >= 2 && s.fontsEnd <= s.at,
        `${label}: sent after the held-back fonts arrived (${s.fontFiles} files, ${Math.round(s.fontsEnd)} ≤ ${Math.round(s.at)} ms)`
    );
    check(s.fonts, `${label}: document.fonts reports both fonts ready`);
}

const browser = await chromium.launch();
for (const [width, height] of [
    [1280, 720],
    [960, 540],
]) {
    console.log(`\n######## ${width}×${height}`);
    await run(browser, {
        width,
        height,
        label: 'night',
        day: false,
        calm: false,
    });
    await run(browser, { width, height, label: 'day', day: true, calm: false });
    await run(browser, {
        width,
        height,
        label: 'reduced motion',
        day: false,
        calm: true,
    });
}
await browser.close();
process.exit(failures ? 1 : 0);
