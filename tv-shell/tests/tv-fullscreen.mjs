/**
 * Fullscreen playback in the TV layout (tv.js), at 1280×720 and 960×540, remote keys only
 * once a starting element is focused:
 *
 *   OK on Play / an episode / a channel   real fullscreen at once (the app's player surface),
 *                                         black with a loading ring until the picture moves
 *   a stall after the start               the ring again after 1 s, gone when it moves
 *   no start in 15 s, or an error         a message, still fullscreen; Back returns
 *   OK or an arrow on the picture         the controls, focus on play/pause, then between them
 *   the timeline                          one Left/Right only explains; a double tap chooses a
 *                                         point (each tap moves it), OK jumps, Back cancels
 *   Back twice on a movie / episode       closes it, focus on its Play / episode (one Back
 *                                         only warns: tests/tv-double-back.mjs)
 *   Back twice on a live channel          stops it for real: the provider connection closes
 *   fullscreen refused                    the player fills the screen with CSS (option B)
 *   phone / tablet layout                 unchanged: no fullscreen on OK
 *
 * Uses the mock provider's large catalog (`many`/`pass`): its live channels keep the connection
 * open like a provider's (counted at /__open-streams) and movie 129999 never starts.
 *
 *   node tests/tv-fullscreen.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331] [--shots dir]
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const args = process.argv.slice(2);
const opt = (name, def) => {
    const i = args.indexOf(name);
    return i === -1 ? def : args[i + 1];
};
const URL_ = opt('--url', 'http://127.0.0.1:43330');
const PROVIDER = opt('--provider', 'http://127.0.0.1:43331');
const SHOTS = opt('--shots', join(dirname(fileURLToPath(import.meta.url)), 'shots', 'fullscreen'));
mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PLAY_BUTTON = 'button.play-btn:not(.play-btn--secondary)';

/** Fullscreen state, the overlay's mode, the focused element and the player. */
function state(page) {
    return page.evaluate(() => {
        const surface = document.querySelector('app-web-player-view');
        const overlay = document.querySelector('.tv-shell-playback');
        const a = document.activeElement;
        const video = surface?.querySelector('video');
        return {
            fullscreen: !!document.fullscreenElement && document.fullscreenElement.matches('app-web-player-view'),
            filled: !!document.querySelector('app-web-player-view.tv-shell-fill'),
            mode: overlay ? overlay.getAttribute('data-mode') : null,
            message: overlay?.innerText.replace(/\s+/g, ' ').trim() || '',
            note: document.querySelector('.tv-shell-timeline-note')?.innerText.replace(/\s+/g, ' ').trim() || '',
            focus: a && a !== document.body ? (a.getAttribute('aria-label') || a.innerText || a.tagName).replace(/\s+/g, ' ').trim().slice(0, 50) : '(nothing)',
            focusInPlayer: !!surface && !!a && surface.contains(a) && a.tagName !== 'VIDEO',
            focusIsPlayPause: !!a && a.matches('.player-controls__play'),
            ring: !!a && (a.classList.contains('tv-focus') || !!a.closest('.tv-focus')),
            inlinePlayer: !!document.querySelector('app-portal-inline-player .player-shell'),
            videoSrc: video ? video.currentSrc || video.getAttribute('src') || '' : null,
            time: video ? video.currentTime : null,
        };
    });
}

/** Poll `state` until `test(s)` holds (up to `ms`); returns the last state and every mode seen. */
async function waitFor(page, ms, test) {
    const modes = new Set();
    const start = Date.now();
    let s;
    do {
        s = await state(page);
        if (s.mode) modes.add(s.mode);
        if (test(s)) return { ok: true, s, modes };
        await sleep(100);
    } while (Date.now() - start < ms);
    return { ok: false, s, modes };
}

/** Leaving fullscreen playback takes two Backs (the first shows "press Back again"). */
async function backTwice(page) {
    await page.keyboard.press('F9');
    await page.waitForTimeout(300);
    await page.keyboard.press('F9');
}

async function openStreams() {
    const res = await fetch(`${PROVIDER}/__open-streams`);
    return (await res.json()).live;
}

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
function longVideo(page, at = 120) {
    return page.evaluate((at) => {
        const v = document.querySelector('app-web-player-view video');
        let time = at;
        let paused = false;
        Object.defineProperty(v, 'duration', { configurable: true, get: () => 600 });
        Object.defineProperty(v, 'currentTime', { configurable: true, get: () => time, set: (t) => { time = t; } });
        Object.defineProperty(v, 'paused', { configurable: true, get: () => paused });
        Object.defineProperty(v, 'ended', { configurable: true, get: () => false });
        window.__zonesClock = setInterval(() => { if (!paused && !window.__zonesFrozen) time += 0.25; }, 250);
        window.__zonesPause = (p) => { paused = p; };
    }, at);
}

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    const page = await context.newPage();
    const source = await addSource(page);
    const tag = `${width}x${height}`;

    console.log('1. a movie: OK on Play goes fullscreen at once, black with the ring until it plays');
    await open(page, `${source}/vod/1201/120103`);
    await page.waitForTimeout(1200);
    check(await focus(page, PLAY_BUTTON), 'the movie\'s Play button is focused');
    await page.keyboard.press('Enter');
    let r = await waitFor(page, 1500, (s) => s.fullscreen);
    check(r.ok, 'OK on Play puts the player in real fullscreen within 1.5 s' + (r.ok ? '' : ` (fullscreen=${r.s.fullscreen}, filled=${r.s.filled})`));
    r = await waitFor(page, 8000, (s) => s.mode === 'none');
    check(r.modes.has('loading'), 'black with the loading ring before the picture moves');
    check(r.ok, 'the ring goes away once the movie plays' + (r.ok ? '' : ` (mode ${r.s.mode})`));
    await page.screenshot({ path: join(SHOTS, `${tag}-movie-playing.png`) });

    console.log('2. a stall shows the ring after 1 s, and it goes away when the picture moves again');
    await longVideo(page);
    await page.evaluate(() => { window.__zonesFrozen = true; });
    const frozenAt = Date.now();
    r = await waitFor(page, 3000, (s) => s.mode === 'stalled');
    const after = Date.now() - frozenAt;
    check(r.ok && after >= 900, `a stall shows the ring after about 1 s (${after} ms)`);
    await page.evaluate(() => { window.__zonesFrozen = false; });
    r = await waitFor(page, 2000, (s) => s.mode === 'none');
    check(r.ok, 'the ring goes away when the picture moves again');

    console.log('3. OK or an arrow on the picture shows the controls on play/pause; the arrows move between them');
    await page.evaluate(() => document.querySelector('app-web-player-view video')?.focus());
    await page.keyboard.press('ArrowDown');
    r = await waitFor(page, 1500, (s) => s.focusIsPlayPause && s.ring);
    check(r.ok, 'an arrow on the picture lands on play/pause, with the ring' + (r.ok ? '' : ` (focus "${r.s.focus}")`));
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(250);
    let s = await state(page);
    check(s.focusInPlayer && !s.focusIsPlayPause && s.ring && s.fullscreen, `Left moves to another control, still fullscreen ("${s.focus}")`);
    await page.evaluate(() => document.querySelector('app-web-player-view video')?.focus());
    await page.keyboard.press('Enter');
    r = await waitFor(page, 1500, (s) => s.focusIsPlayPause);
    check(r.ok && r.s.fullscreen, 'OK on the picture shows the controls too, without leaving fullscreen');

    console.log('4. the timeline: one tap explains, a double tap chooses a point, OK jumps, Back cancels');
    await page.evaluate(() => window.__zonesPause(true));
    check(await focus(page, 'input.player-controls__slider--timeline'), 'the timeline is focused');
    const t0 = (await state(page)).time;
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    s = await state(page);
    check(Math.abs(s.time - t0) < 0.01, `one Right does not move the position (${t0.toFixed(1)} → ${s.time.toFixed(1)})`);
    check(/twice|dos veces/i.test(s.note), `one Right shows how to move ("${s.note}")`);
    await page.waitForTimeout(700);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(80);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(200);
    s = await state(page);
    // The note shows whole seconds of t0 ± 10 s steps (t0 is about 2:00.5).
    const clock = (t) => `${Math.floor(Math.round(t) / 60)}:${String(Math.round(t) % 60).padStart(2, '0')}`;
    check(s.note.includes(clock(t0 - 10)) && Math.abs(s.time - t0) < 0.01, `a double Left chooses 10 s earlier without moving yet ("${s.note}")`);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(200);
    s = await state(page);
    check(s.note.includes(clock(t0 - 20)), `each further Left moves the chosen point ("${s.note}")`);
    await page.keyboard.press('F9');
    await page.waitForTimeout(300);
    s = await state(page);
    check(!s.note && Math.abs(s.time - t0) < 0.01 && s.fullscreen, 'Back cancels: no jump, the note goes, still fullscreen');
    await page.waitForTimeout(700);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(80);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(80);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
    s = await state(page);
    check(s.note.includes(clock(t0 + 20)), `a double Right then Right chooses 20 s later ("${s.note}")`);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    s = await state(page);
    check(Math.abs(s.time - (t0 + 20)) < 0.5 && !s.note, `OK jumps there (${s.time.toFixed(1)} s)`);
    await page.screenshot({ path: join(SHOTS, `${tag}-movie-controls.png`) });

    console.log('5. Back (twice) on a movie closes it and returns to its Play button');
    await backTwice(page);
    r = await waitFor(page, 4000, (s) => !s.fullscreen && !s.inlinePlayer && /Play/.test(s.focus) && s.ring);
    check(r.ok, 'Back leaves fullscreen, closes the movie and lands on Play' + (r.ok ? '' : ` (fullscreen=${r.s.fullscreen}, player=${r.s.inlinePlayer}, focus "${r.s.focus}")`));

    console.log('6. an episode: OK goes fullscreen; Back closes it and returns to the episode');
    await open(page, `${source}/series/1301/130101`);
    await page.waitForTimeout(1500);
    check(await focus(page, 'button[aria-label^="Play episode 2"]'), 'episode 2 is focused');
    await page.keyboard.press('Enter');
    r = await waitFor(page, 1500, (s) => s.fullscreen);
    check(r.ok, 'OK on an episode puts it in real fullscreen within 1.5 s');
    await page.waitForTimeout(800);
    await backTwice(page);
    r = await waitFor(page, 4000, (s) => !s.fullscreen && !s.inlinePlayer && /Play episode 2/.test(s.focus));
    check(r.ok, 'Back closes the episode and lands on it' + (r.ok ? '' : ` (player=${r.s.inlinePlayer}, focus "${r.s.focus}")`));

    console.log('7. a live channel: fullscreen at once; Back stops it for real and returns to that channel');
    await open(page, `${source}/live`);
    check(await focus(page, 'mat-card', /Live Group 01 Channel 03/), 'channel 03 is focused');
    await page.keyboard.press('Enter');
    r = await waitFor(page, 1500, (s) => s.fullscreen);
    check(r.ok, 'OK on a channel puts it in real fullscreen within 1.5 s');
    const before = await openStreams();
    check(before >= 1, `the channel holds a connection to the provider (${before} open)`);
    await backTwice(page);
    const stopAt = Date.now();
    let streams = before;
    while (Date.now() - stopAt < 1500 && streams > 0) {
        await sleep(100);
        streams = await openStreams();
    }
    s = await state(page);
    check(streams === 0, `Back closes the provider connection at once (${streams} open after ${Date.now() - stopAt} ms)`);
    check(!s.fullscreen && !s.videoSrc, `Back leaves fullscreen and the player has no stream left (src "${s.videoSrc ?? 'no video'}")`);
    r = await waitFor(page, 3000, (s) => /Live Group 01 Channel 03/.test(s.focus) && s.ring);
    check(r.ok, 'Back returns to that channel' + (r.ok ? '' : ` (focus "${r.s.focus}")`));
    await page.waitForTimeout(1500);
    check((await openStreams()) === 0, 'the stopped channel does not reconnect by itself');

    console.log('8. a channel that cannot play: the message, in fullscreen; Back returns');
    await page.keyboard.press('Enter');
    r = await waitFor(page, 16000, (s) => s.mode === 'error');
    check(r.ok && r.s.fullscreen && /could not|no se pudo/i.test(r.s.message) && /back|atrás/i.test(r.s.message),
        `an unplayable channel shows the message in fullscreen ("${r.s.message}")`);
    await page.screenshot({ path: join(SHOTS, `${tag}-live-error.png`) });
    await page.keyboard.press('F9');
    r = await waitFor(page, 3000, (s) => !s.fullscreen && /Live Group 01 Channel 03/.test(s.focus));
    check(r.ok, 'Back from the message returns to the channel');

    console.log('9. no start within 15 s: the message; Back returns to Play');
    await open(page, `${source}/vod/1201/129999`);
    await page.waitForTimeout(1200);
    check(await focus(page, PLAY_BUTTON), 'the movie that never starts is on screen');
    await page.keyboard.press('Enter');
    const startedAt = Date.now();
    r = await waitFor(page, 13000, (s) => s.mode === 'error');
    check(!r.ok && r.s.mode === 'loading' && r.s.fullscreen, `still loading, in fullscreen, at ${Math.round((Date.now() - startedAt) / 1000)} s`);
    r = await waitFor(page, 5000, (s) => s.mode === 'error');
    check(r.ok && /could not|no se pudo/i.test(r.s.message), `the message after 15 s (${Math.round((Date.now() - startedAt) / 1000)} s)`);
    await page.keyboard.press('F9');
    r = await waitFor(page, 4000, (s) => !s.fullscreen && !s.inlinePlayer && /Play/.test(s.focus));
    check(r.ok, 'Back closes it and lands on Play');

    console.log('10. fullscreen refused: the player fills the screen (option B); Back undoes it');
    await page.evaluate(() => {
        Element.prototype.requestFullscreen = function () { return Promise.reject(new Error('refused')); };
    });
    await page.evaluate(() => document.querySelector('button.play-btn:not(.play-btn--secondary)')?.focus());
    await page.keyboard.press('Enter');
    r = await waitFor(page, 2000, (s) => s.filled);
    const box = await page.evaluate(() => {
        const r = document.querySelector('app-web-player-view.tv-shell-fill')?.getBoundingClientRect();
        return r ? { w: Math.round(r.width), h: Math.round(r.height) } : null;
    });
    check(r.ok && !r.s.fullscreen && box && box.w === width && box.h === height, `refused fullscreen: the player covers the whole screen (${box ? `${box.w}×${box.h}` : 'no'})`);
    await backTwice(page);
    r = await waitFor(page, 4000, (s) => !s.filled && !s.inlinePlayer && /Play/.test(s.focus));
    check(r.ok, 'Back closes it and the page is back to normal');
    await context.close();
}

console.log('\n11. phone / tablet layout: OK does not go fullscreen');
{
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true });
    await context.addInitScript(() => { window.__tvShellTouchLayout = true; });
    const page = await context.newPage();
    const source = await addSource(page);
    await open(page, `${source}/vod/1201/120103`);
    await page.waitForTimeout(1200);
    await focus(page, PLAY_BUTTON);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(2000);
    const s = await state(page);
    check(!s.fullscreen && !s.filled && !s.mode, 'the touch layout keeps the player in the page');
    await context.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
