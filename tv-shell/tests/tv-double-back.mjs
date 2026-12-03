/**
 * Double Back to leave fullscreen playback in the TV layout (tv.js), at 1280×720 and 960×540:
 *
 *   first Back on a playing movie / channel   it does not leave: the controls show and
 *                                             "Press Back again to exit" for 3 s
 *   after 3 s                                 the notice goes, nothing else happens
 *   second Back within 3 s                    leaves: the movie closes (focus on Play), the
 *                                             channel stops (no provider connection left)
 *   the gear's panel open                     Back closes it, without counting as the first Back
 *   choosing a timeline point                 Back cancels it, without counting either
 *
 * Uses the mock provider's large catalog (`many`/`pass`), as tests/tv-fullscreen.mjs.
 *
 *   node tests/tv-double-back.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
const openStreams = async () => (await (await fetch(`${PROVIDER}/__open-streams`)).json()).live;

function state(page) {
    return page.evaluate(() => {
        const a = document.activeElement;
        const surface = document.querySelector('app-web-player-view');
        return {
            fullscreen: !!document.fullscreenElement,
            inline: !!document.querySelector('app-portal-inline-player .player-shell'),
            note: document.querySelector('.tv-shell-timeline-note')?.innerText.replace(/\s+/g, ' ').trim() || '',
            focus: a && a !== document.body ? (a.getAttribute('aria-label') || a.innerText || a.tagName).replace(/\s+/g, ' ').trim().slice(0, 50) : '(nothing)',
            focusIsPlayPause: !!a && a.matches('.player-controls__play'),
            panel: !!surface?.querySelector('[data-test-id="player-settings-close"]'),
        };
    });
}

async function waitFor(page, ms, test) {
    const start = Date.now();
    let s;
    do {
        s = await state(page);
        if (await test(s)) return { ok: true, s };
        await sleep(100);
    } while (Date.now() - start < ms);
    return { ok: false, s };
}

const back = (page) => page.keyboard.press('F9');

async function open(page, path) {
    await page.goto(URL_ + path, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!window.__tvShell && !!document.querySelector('.app-rail a[href]'));
    await page.waitForTimeout(1500);
}

async function focus(page, selector, text) {
    const ok = await page.evaluate(([selector, source]) => {
        const re = source ? new RegExp(source) : null;
        const el = [...document.querySelectorAll(selector)].find((e) => e.getBoundingClientRect().width > 0 &&
            (!re || re.test(e.getAttribute('aria-label') || e.innerText || '')));
        el?.scrollIntoView({ block: 'nearest' });
        el?.focus();
        return !!el;
    }, [selector, text ? text.source : null]);
    await page.waitForTimeout(250);
    return ok;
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

/** The test clip lasts two seconds: make the player's video a 10-minute one that keeps playing. */
function longVideo(page) {
    return page.evaluate(() => {
        const v = document.querySelector('app-web-player-view video');
        let time = 120;
        Object.defineProperty(v, 'duration', { configurable: true, get: () => 600 });
        Object.defineProperty(v, 'currentTime', { configurable: true, get: () => time, set: (t) => { time = t; } });
        Object.defineProperty(v, 'paused', { configurable: true, get: () => false });
        Object.defineProperty(v, 'ended', { configurable: true, get: () => false });
        window.__clock = setInterval(() => { time += 0.25; }, 250);
    });
}

async function playMovie(page, source) {
    await open(page, `${source}/vod/1201/120103`);
    await page.waitForTimeout(1200);
    await focus(page, PLAY_BUTTON);
    await page.keyboard.press('Enter');
    await waitFor(page, 8000, (s) => s.fullscreen);
    await page.waitForTimeout(2500);
    await longVideo(page);
    await page.evaluate(() => document.querySelector('app-web-player-view video')?.focus());
    await page.waitForTimeout(300);
}

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    const page = await context.newPage();
    const source = await addSource(page);

    console.log('1. a movie: the first Back does not leave; it shows the controls and the notice');
    await playMovie(page, source);
    await back(page);
    let r = await waitFor(page, 1500, (s) => /again|otra vez/i.test(s.note));
    check(r.ok && r.s.fullscreen && r.s.inline, `still in fullscreen, with "${r.s.note}"`);
    check(r.s.focusIsPlayPause, `the controls show, focus on play/pause ("${r.s.focus}")`);

    console.log('2. after 3 s the notice goes and nothing else happens');
    await page.waitForTimeout(3300);
    let s = await state(page);
    check(!s.note && s.fullscreen && s.inline, 'the notice is gone, the movie still plays in fullscreen');

    console.log('3. Back twice within 3 s leaves: the movie closes, focus on Play');
    await back(page);
    await page.waitForTimeout(600);
    await back(page);
    r = await waitFor(page, 4000, (s) => !s.inline && /Play|Continue/.test(s.focus));
    check(r.ok && !r.s.fullscreen, `closed, focus on "${r.s.focus}"`);
    check(!r.s.note, 'no notice left behind');

    console.log('4. the gear\'s panel: Back closes it first, without counting');
    await playMovie(page, source);
    await page.evaluate(() => {
        const view = document.querySelector('app-web-player-view');
        view?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
        view?.querySelector('.player-controls__tune')?.click();
    });
    r = await waitFor(page, 3000, (s) => s.panel);
    check(r.ok, 'the gear\'s panel is open');
    await back(page);
    r = await waitFor(page, 1500, (s) => !s.panel);
    check(r.ok && r.s.fullscreen && !r.s.note, 'Back closes the panel: no notice, still fullscreen');
    await back(page);
    r = await waitFor(page, 1500, (s) => /again|otra vez/i.test(s.note));
    check(r.ok && r.s.inline, 'the next Back is the first one: the notice, still playing');
    await back(page);
    r = await waitFor(page, 4000, (s) => !s.inline);
    check(r.ok, 'and the second one leaves');

    console.log('5. choosing a timeline point: Back cancels it, without counting');
    await playMovie(page, source);
    await focus(page, 'input.player-controls__slider--timeline');
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(80);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(250);
    s = await state(page);
    check(/\d:\d\d/.test(s.note), `a point is being chosen ("${s.note}")`);
    await back(page);
    await page.waitForTimeout(300);
    s = await state(page);
    check(!s.note && s.fullscreen && s.inline, 'Back cancels it: no notice, still fullscreen');
    await back(page);
    r = await waitFor(page, 1500, (s) => /again|otra vez/i.test(s.note));
    check(r.ok && r.s.inline, 'the next Back is the first one');
    await back(page);
    r = await waitFor(page, 4000, (s) => !s.inline);
    check(r.ok, 'and the second one leaves');

    console.log('6. a live channel: one Back keeps it; two stop it and close the connection');
    await open(page, `${source}/live`);
    await focus(page, 'mat-card', /Live Group 01 Channel 03/);
    await page.keyboard.press('Enter');
    r = await waitFor(page, 4000, (s) => s.fullscreen);
    await page.waitForTimeout(2500);
    check(r.ok && (await openStreams()) === 1, 'the channel plays in fullscreen, one connection');
    await page.evaluate(() => document.querySelector('app-web-player-view video')?.focus());
    await back(page);
    r = await waitFor(page, 1500, (s) => /again|otra vez/i.test(s.note));
    await page.waitForTimeout(500);
    check(r.ok && r.s.fullscreen && (await openStreams()) === 1, 'the first Back keeps it playing, with the notice');
    await back(page);
    const closed = await (async () => {
        for (let i = 0; i < 40; i++) {
            if ((await openStreams()) === 0) return true;
            await sleep(100);
        }
        return false;
    })();
    s = await state(page);
    check(closed && !s.fullscreen && /Channel 03/.test(s.focus), `the second Back stops it: no connection, focus on "${s.focus}"`);
    await context.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
