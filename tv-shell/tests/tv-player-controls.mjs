/**
 * The web player's controls with the Android TV remote (TV layout, bridge simulated, Media3 off so
 * the web player plays), at 1280×720 and 960×540:
 *
 *   controls shown with a key       they hide about 4 s after the last key, even with the focus
 *                                   on play/pause
 *   a key while they are hidden     only shows them again: OK does not press the focused control
 *   the gear's panel open           the controls stay
 *   opening the gear                the focus lands on its first option; Back closes it and the
 *                                   focus returns to the gear
 *   a PC / browser (no bridge)      unchanged: keyboard focus keeps the controls up
 *
 * Uses the mock provider's large catalog (`many`/`pass`).
 *
 *   node tests/tv-player-controls.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
const PLAY_BUTTON = 'button.play-btn:not(.play-btn--secondary)';

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function state(page) {
    return page.evaluate(() => {
        const a = document.activeElement;
        const panel = document.querySelector('app-web-player-view [data-test-id="player-settings-close"]')?.closest('.player-settings, app-player-settings-panel');
        return {
            bar: !!document.querySelector('app-web-player-view .player-controls__bar--visible'),
            focus: a && a !== document.body ? (a.getAttribute('aria-label') || a.innerText || a.tagName).replace(/\s+/g, ' ').trim().slice(0, 40) : '(nothing)',
            onPlayPause: !!a && a.matches('.player-controls__play'),
            onGear: !!a && a.matches('.player-controls__tune'),
            panel: !!panel,
            onFirstOption: !!panel && !!a && a === panel.querySelector('.player-settings__body button:not([disabled])'),
            pauses: window.__pauses || 0,
        };
    });
}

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

/** Plays the movie in fullscreen as a 10-minute video that keeps playing; counts pause() calls. */
async function playMovie(page, source) {
    await open(page, `${source}/vod/1201/120103`);
    await page.waitForTimeout(1200);
    await page.evaluate((sel) => document.querySelector(sel)?.focus(), PLAY_BUTTON);
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !!document.fullscreenElement || !!document.querySelector('.tv-shell-fill'), null, { timeout: 8000 });
    await page.waitForTimeout(2500);
    await page.evaluate(() => {
        const v = document.querySelector('app-web-player-view video');
        let time = 120;
        window.__pauses = 0;
        v.pause = () => { window.__pauses += 1; };
        Object.defineProperty(v, 'duration', { configurable: true, get: () => 600 });
        Object.defineProperty(v, 'currentTime', { configurable: true, get: () => time, set: (t) => { time = t; } });
        Object.defineProperty(v, 'paused', { configurable: true, get: () => false });
        Object.defineProperty(v, 'ended', { configurable: true, get: () => false });
        setInterval(() => { time += 0.25; v.dispatchEvent(new Event('timeupdate')); }, 250);
        v.dispatchEvent(new Event('playing'));
        v.focus();
    });
    await page.waitForTimeout(300);
}

/** Seconds until the controls hide (null if they stay `limit` seconds). */
async function hideAfter(page, limit) {
    const start = Date.now();
    while (Date.now() - start < limit * 1000) {
        if (!(await state(page)).bar) return (Date.now() - start) / 1000;
        await sleep(100);
    }
    return null;
}

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    // The TV app's bridge, with Media3 off: the web player plays, as when HTML is chosen.
    await context.addInitScript(() => {
        window.TvShell = { postMessage: () => {} };
        window.iptvnatorAndroidPlaybackEnabled = false;
    });
    const page = await context.newPage();
    const source = await addSource(page);

    console.log('1. the controls hide about 4 s after the last key, even with the focus on play/pause');
    await playMovie(page, source);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(300);
    let s = await state(page);
    check(s.bar && s.onPlayPause, `a key shows them, focus on play/pause ("${s.focus}")`);
    const hid = await hideAfter(page, 8);
    check(hid !== null && hid >= 3 && hid <= 5.5, `they hide by themselves (${hid === null ? 'still shown after 8 s' : `after ${(hid + 0.3).toFixed(1)} s`})`);

    console.log('2. with the controls hidden, the first OK only shows them');
    const pausesBefore = (await state(page)).pauses;
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    s = await state(page);
    check(s.bar && s.onPlayPause, 'OK shows the controls on play/pause');
    check(s.pauses === pausesBefore, `and does not pause the video (${s.pauses - pausesBefore} pause calls)`);

    console.log('3. the gear: focus on its first option; the controls stay while it is open; Back returns to the gear');
    await page.evaluate(() => document.querySelector('app-web-player-view .player-controls__tune')?.focus());
    await page.waitForTimeout(200);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(800);
    s = await state(page);
    check(s.panel && s.onFirstOption, `the panel opens with the focus on its first option ("${s.focus}")`);
    check((await hideAfter(page, 6)) === null, 'the controls stay while the panel is open (6 s)');
    // With the bridge, Back comes from the app (no F9 emulation), as on the TV.
    await page.evaluate(() => window.__tvShell.back());
    await page.waitForTimeout(600);
    s = await state(page);
    check(!s.panel && s.onGear, `Back closes it and the focus returns to the gear ("${s.focus}")`);
    await context.close();
}

console.log('\n4. a PC / browser (no TV bridge): keyboard focus keeps the controls up, as before');
{
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    const source = await addSource(page);
    await playMovie(page, source);
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(300);
    check((await hideAfter(page, 6)) === null, 'the controls stay with the keyboard focus on them (6 s)');
    await context.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
