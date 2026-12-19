/**
 * A live channel that stops by itself, with the web player (TV layout, bridge simulated, Media3
 * off), at 1280×720 and 960×540:
 *
 *   the provider drops the channel, then answers 403 once   the player opens it again by itself:
 *                                                           the ring, never the error message
 *   it drops it and answers 404                             no retry: the message at once
 *   a channel that answers 403 when it opens                the message at once (not a cut)
 *   Back twice while an attempt waits                       nothing opens afterwards
 *   the provider                                            never more than one live connection
 *                                                           (`/__open-streams`)
 *
 * Media3's side follows the same rules (LiveReconnectTest). Uses the mock provider's live HLS
 * that really plays (`hls`/`pass`, mock-live-hls.mjs) and its `/__cut-live`. HLS requests are
 * short: "connections" are the requests open at once.
 *
 *   node tests/tv-live-reconnect.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
const streams = async () => (await fetch(`${PROVIDER}/__open-streams`)).json();
const live = async () => (await streams()).live;
const cut = (then, times) => fetch(`${PROVIDER}/__cut-live?then=${then}&times=${times}`);

async function waitFor(ms, test) {
    const start = Date.now();
    let value;
    do {
        value = await test();
        if (value) return value;
        await sleep(50);
    } while (Date.now() - start < ms);
    return value;
}

/** The TV layer's playback overlay: loading / stalled (the ring), error (the message), none. */
/** The overlay's mode, or "error" when the app's own error panel is up (tv.js does not see it). */
const mode = (page) => page.evaluate(() => {
    const panel = [...document.querySelectorAll('app-playback-diagnostic-panel')].some((e) => e.getClientRects().length > 0);
    return panel ? 'error' : document.querySelector('.tv-shell-playback')?.getAttribute('data-mode') || '';
});
const videoTime = (page) => page.evaluate(() => document.querySelector('app-web-player-view video')?.currentTime ?? -1);
/** The picture moves: no ring or message, and the video's time goes on. */
async function playing(page) {
    if ((await mode(page)) !== 'none') return false;
    const t = await videoTime(page);
    await sleep(600);
    return t >= 0 && (await videoTime(page)) > t;
}

/** Every overlay mode and the most live connections seen while `ms` pass. */
async function watch(page, ms, until) {
    const modes = new Set();
    let most = 0;
    const start = Date.now();
    while (Date.now() - start < ms) {
        modes.add(await mode(page));
        most = Math.max(most, await live());
        if (until && (await until())) break;
        await sleep(50);
    }
    return { modes, most };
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
    for (const [name, value] of [['title', 'Live HLS portal'], ['serverUrl', PROVIDER], ['username', 'hls'], ['password', 'pass']]) {
        await dialog.locator(`input[formcontrolname="${name}"]`).fill(value);
    }
    await dialog.getByRole('button', { name: 'Add playlist', exact: true }).click();
    await page.waitForURL(/\/workspace\/xtreams\/[^/]+\//, { timeout: 20000 });
    return new URL(page.url()).pathname.replace(/\/[^/]+$/, '');
}

async function openCategory(page, source, name) {
    await open(page, `${source}/live`);
    await page.evaluate((name) => [...document.querySelectorAll('button.category-item')]
        .find((e) => e.innerText.includes(name)).click(), name);
    await page.locator('button.channel-content').first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(500);
}

/** OK on the channel row showing `label`. */
async function play(page, label) {
    await page.evaluate((label) => [...document.querySelectorAll('button.channel-content')]
        .find((e) => e.innerText.includes(label))?.focus(), label);
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
}

const back = (page) => page.evaluate(() => window.__tvShell.back());

/** tv.js's "live reconnect ..." diagnostics, as the Android bridge receives them. */
const reconnects = (page) => page.evaluate(() => window.__shellMessages
    .filter((m) => m[0] === 'channelLog' && String(m[1]).startsWith('live reconnect')).map((m) => String(m[1])));
const clearReconnects = (page) => page.evaluate(() => { window.__shellMessages.length = 0; });

async function leave(page) {
    await back(page);
    await page.waitForTimeout(400);
    await back(page);
    await waitFor(5000, async () => (await live()) === 0 && !(await mode(page)));
    await page.waitForTimeout(500);
}

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    await cut(0, 0);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    await context.addInitScript(() => {
        window.__shellMessages = [];
        window.TvShell = { postMessage: (message) => window.__shellMessages.push(JSON.parse(message)) };
        window.iptvnatorAndroidPlaybackEnabled = false;
    });
    const page = await context.newPage();
    const source = await addSource(page);
    await openCategory(page, source, 'Live Group 02');

    console.log('1. the provider stops (503 until hls.js gives up), then answers 403 once');
    await play(page, 'Live Group 02 Channel 03');
    check(await waitFor(15000, () => playing(page)), 'the channel plays');
    await clearReconnects(page);
    await cut('503,503,503,403', 0);
    let seen = await watch(page, 25000, async () => (await streams()).cutLeft === 0 && (await playing(page)));
    check(await playing(page), `it plays again by itself (modes seen: ${[...seen.modes].join(', ')})`);
    check(!seen.modes.has('error'), 'the error message never showed');
    check(seen.modes.has('loading') || seen.modes.has('stalled'), 'the ring showed meanwhile');
    check((await reconnects(page)).some((t) => t.startsWith('live reconnect 1/3')), `the player reconnected (${(await reconnects(page)).join(' | ')})`);
    check((await streams()).cutAnswered.at(-1) === 'n.m3u8 403', `after the cut a 403 is retried (${(await streams()).cutAnswered.join(', ')})`);
    check(seen.most <= 1, `never more than one live connection (most at once: ${seen.most})`);
    await leave(page);

    console.log('2. it stops and answers 404: no reconnect');
    await play(page, 'Live Group 02 Channel 03');
    check(await waitFor(15000, () => playing(page)), 'the channel plays');
    await clearReconnects(page);
    await cut(404, 10);
    seen = await watch(page, 10000, async () => (await mode(page)) === 'error');
    check((await mode(page)) === 'error', `the error message shows (modes seen: ${[...seen.modes].join(', ')})`);
    await page.waitForTimeout(3000);
    check(!(await reconnects(page)).some((t) => t.startsWith('live reconnect 1')), `no reconnect after a 404 (${(await reconnects(page)).join(' | ')})`);
    const answered404 = (await streams()).cutAnswered;
    check(answered404.every((a) => a === 'n.m3u8 404') && answered404.length <= 3, `only hls.js's own playlist retries (${answered404.join(', ')})`);
    check((await live()) === 0, 'no live connection left open');
    await cut(0, 0);
    await leave(page);

    console.log('3. a channel that answers 403 when it opens: the message at once');
    await clearReconnects(page);
    await cut(403, 10);
    await play(page, 'Live Group 02 Channel 04');
    seen = await watch(page, 8000, async () => (await mode(page)) === 'error');
    check((await mode(page)) === 'error', 'the error message shows');
    await page.waitForTimeout(3000);
    check(!(await reconnects(page)).some((t) => t.startsWith('live reconnect 1')), `no reconnect on a first open (${(await reconnects(page)).join(' | ')})`);
    // The app's own one-time HLS → TS format change (tryAutoLiveFormat) is the only second request.
    const answered403 = (await streams()).cutAnswered.join(', ');
    check(answered403 === 'n.m3u8 403, n.ts 403', `the playlist, then the TS format once (${answered403})`);
    await cut(0, 0);
    await leave(page);

    console.log('4. Back twice while an attempt waits');
    await play(page, 'Live Group 02 Channel 03');
    check(await waitFor(15000, () => playing(page)), 'the channel plays');
    await cut(503, 10);
    check(await waitFor(4000, async () => (await streams()).cutLeft < 10), 'the first attempt got its 503');
    await leave(page);
    const left = (await streams()).cutLeft;
    const opened = (await streams()).opened;
    seen = await watch(page, 8000);
    check((await streams()).cutLeft === left && (await streams()).opened === opened, 'nothing was requested after leaving');
    check(seen.most === 0, 'no live connection after leaving');
    await cut(0, 0);

    await context.close();
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
