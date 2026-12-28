/**
 * Back after moving a live channel between players closes the provider connection (TV layout),
 * repeated `--runs` times at 1280×720 and 960×540. Each run, on the mock provider's large catalog
 * (`many`/`pass`, live channels keep the connection open, counted at /__open-streams):
 *
 *   OK on a channel (HTML chosen in Settings)   it plays in HTML
 *   gear → Video.js, gear → Media3              the web player lets go of the stream for Media3
 *   Media3's "Player" menu → HTML               the channel is back in the HTML player
 *   Back                                        no connection left
 *
 * and never more than one connection at once. The Android bridge is simulated as in
 * tests/tv-media3-default.mjs. Regression: tv.js used to end its playback session when the
 * <video> went away for a moment (an engine swap, Media3), so Back no longer stopped the channel.
 *
 *   node tests/tv-player-switch-back.mjs [--runs 10] [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
const RUNS = Number(opt('--runs', '1'));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const openStreams = async () => (await (await fetch(`${PROVIDER}/__open-streams`)).json()).live;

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

function tvBridge() {
    window.__shellMessages = [];
    window.TvShell = { postMessage: (message) => window.__shellMessages.push(JSON.parse(message)) };
    window.iptvnatorAndroidPlaybackEnabled = true;
}

const engine = (page, tag) => page.evaluate((tag) => {
    const video = document.querySelector(`app-web-player-view ${tag} video`);
    return !!video && !!(video.currentSrc || video.getAttribute('src'));
}, tag);
const webEngine = (page) => page.evaluate(() =>
    !!document.querySelector('app-web-player-view :is(app-html-video-player, app-vjs-player, app-art-player)'));
const nativeRequests = (page) => page.evaluate(() =>
    window.__shellMessages.filter(([name]) => name === 'playNative').length);

async function gear(page, player) {
    await page.evaluate(() => {
        if (document.querySelector('[data-test-id="player-settings-player"]')) return;
        const view = document.querySelector('app-web-player-view');
        view?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
        view?.querySelector('.player-controls__tune')?.click();
    });
    const option = page.locator(`[data-test-id="player-settings-player"] [data-player="${player}"]`);
    await option.waitFor({ timeout: 4000 });
    await option.click();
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

/** One run; returns null when it passed, or what went wrong. */
async function run(page, source) {
    await open(page, `${source}/live`);
    await page.evaluate(() => [...document.querySelectorAll('mat-card')]
        .find((e) => /Live Group 01 Channel 03/.test(e.innerText))?.focus());
    await page.waitForTimeout(250);
    let most = 0;
    let watching = true;
    const watcher = (async () => {
        while (watching) {
            most = Math.max(most, await openStreams());
            await sleep(50);
        }
    })();
    const fail = async (why) => {
        watching = false;
        await watcher;
        return why;
    };
    await page.keyboard.press('Enter');
    if (!(await waitFor(6000, () => engine(page, 'app-html-video-player')))) return fail('the channel did not start in HTML');
    await waitFor(4000, async () => (await openStreams()) >= 1);
    await gear(page, 'videojs');
    if (!(await waitFor(6000, () => engine(page, 'app-vjs-player')))) return fail('gear → Video.js did not switch');
    await page.waitForTimeout(1500);
    const before = await nativeRequests(page);
    await gear(page, 'media3');
    if (!(await waitFor(4000, async () => (await nativeRequests(page)) > before))) return fail('gear → Media3 was not sent');
    if (!(await waitFor(4000, async () => (await openStreams()) === 0 && !(await webEngine(page)))))
        return fail('the web player kept the channel for Media3');
    await page.evaluate(() => {
        const id = window.__shellMessages.filter(([name]) => name === 'playNative').at(-1)[1];
        window.dispatchEvent(new CustomEvent('iptvnator:android-playback-result', {
            detail: { id, result: { started: true, playedMs: 4000, positionMs: 0, durationMs: 0, switchTo: 'html5' } },
        }));
    });
    if (!(await waitFor(6000, () => engine(page, 'app-html-video-player')))) return fail('Media3 → HTML did not come back');
    await waitFor(4000, async () => (await openStreams()) >= 1);
    await page.waitForTimeout(1000);
    // Back twice: the first one only shows "press Back again to exit".
    await page.evaluate(() => window.__tvShell.back());
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__tvShell.back());
    const closed = await waitFor(4000, async () => (await openStreams()) === 0);
    watching = false;
    await watcher;
    if (!closed) return `Back left ${await openStreams()} connection(s) open`;
    if (most > 1) return `${most} connections at once`;
    return null;
}

let failures = 0;
const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    await context.addInitScript(tvBridge);
    const page = await context.newPage();
    const source = await addSource(page);
    await open(page, '/workspace/settings/playback');
    await page.locator('[data-test-id="select-tv-player"]').click();
    await page.locator('mat-option[data-test-id="html5"]').click();
    // Settings save themselves: let the (zoneless) page paint once, then
    // wait until the choice is written.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r))));
    await page.waitForFunction(
        () =>
            document
                .querySelector('form[data-settings-saved]')
                ?.getAttribute('data-settings-saved') === 'true'
    );
    let passed = 0;
    for (let i = 1; i <= RUNS; i++) {
        const problem = await run(page, source);
        if (problem) failures += 1;
        else passed += 1;
        console.log(`  ${problem ? '✗' : '✓'} ${width}×${height} run ${i}: ${problem ?? 'Back closed it, never more than 1 connection'}`);
    }
    console.log(`${width}×${height}: ${passed}/${RUNS} passed`);
    await context.close();
}
console.log(failures ? `\n${failures} run(s) failed` : '\nall runs passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
