/**
 * Media3 on a live channel (TV layout, bridge simulated), at 1280×720 and 960×540:
 *
 *   Media3's Up / Down        the web app picks the next / previous channel of the same category
 *                             and sends it to the same Media3 session (`replaceNative`), with its
 *                             name; Media3 is never closed and reopened for it
 *   Back in Media3            returns to the entry of the channel last watched
 *   the guide strip           Media3 gets the channel's number, name and current programme
 *                             (`nativeChannelInfo`) from the live page's status
 *   the provider              never sees a web connection while Media3 has the channel
 *
 * Media3's side (stopping the old stream before the new one) is native; its rules are checked by
 * the Java tests (ChannelZapperTest). Uses the mock provider's large catalog (`many`/`pass`).
 *
 *   node tests/tv-media3-live.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
const openStreams = async () => (await (await fetch(`${PROVIDER}/__open-streams`)).json()).live;

function tvBridge() {
    window.__shellMessages = [];
    window.TvShell = { postMessage: (message) => window.__shellMessages.push(JSON.parse(message)) };
    window.iptvnatorAndroidPlaybackEnabled = true;
}

const sent = (page, command) =>
    page.evaluate((command) => window.__shellMessages.filter(([name]) => name === command), command);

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

/** Media3's Up/Down, as the Android app passes them to the web app. */
const step = (page, direction) => page.evaluate((direction) =>
    window.dispatchEvent(new CustomEvent('iptvnator:android-channel-step', { detail: { direction } })), direction);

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

const streamId = (url) => (url ?? '').match(/\/(\d+)\.\w+$/)?.[1] ?? '';

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    await context.addInitScript(tvBridge);
    const page = await context.newPage();
    const source = await addSource(page);
    await open(page, `${source}/live`);
    await page.evaluate(() => [...document.querySelectorAll('mat-card')]
        .find((e) => /Live Group 01 Channel 03/.test(e.innerText))?.focus());
    await page.waitForTimeout(250);

    console.log('1. a channel opens in Media3');
    let most = 0;
    let watching = true;
    const watcher = (async () => {
        while (watching) {
            most = Math.max(most, await openStreams());
            await sleep(50);
        }
    })();
    await page.keyboard.press('Enter');
    const first = await waitFor(4000, async () => (await sent(page, 'playNative'))[0]);
    check(!!first && first[2]?.live === true, 'OK sends channel 03 to Media3');
    const firstId = streamId(first?.[2]?.url);

    console.log('2. Media3\'s Up: the next channel of the category, in the same Media3');
    await page.waitForTimeout(1000);
    await step(page, 'up');
    const next = await waitFor(4000, async () => (await sent(page, 'replaceNative'))[0]);
    check(!!next, 'the web app answers with replaceNative');
    check(next?.[1] === first?.[1], 'for the same Media3 session (not a new playNative)');
    check(!!next && streamId(next[2]?.url) !== firstId && next[2]?.live === true,
        `with another live stream (${firstId} → ${streamId(next?.[2]?.url)})`);
    check(/Channel 04/.test(next?.[2]?.title ?? ''), `the next channel of the category, with its name ("${next?.[2]?.title ?? ''}")`);
    check((await sent(page, 'stopNative')).length === 0 && (await sent(page, 'playNative')).length === 1,
        'Media3 is not stopped or reopened');

    console.log('2b. the guide strip: Media3 gets the new channel\'s number, name and programme');
    const strip = await waitFor(4000, async () =>
        (await sent(page, 'nativeChannelInfo')).map(([, info]) => info).find((info) => /Channel 04/.test(info?.title ?? '')));
    check(!!strip && /^\d+\. /.test(strip.title), `the strip names the channel with its number ("${strip?.title ?? ''}")`);
    console.log(`     programme: "${strip?.programme ?? ''}"`);

    console.log('3. Media3\'s Down: the previous channel');
    for (const [at, channel] of [[1, '03'], [2, '02']]) {
        await page.waitForTimeout(800);
        await step(page, 'down');
        const previous = await waitFor(4000, async () => (await sent(page, 'replaceNative'))[at]);
        check(new RegExp(`Channel ${channel}`).test(previous?.[2]?.title ?? ''),
            `Down plays channel ${channel} ("${previous?.[2]?.title ?? ''}")`);
    }
    await page.waitForTimeout(1500);
    const web = await page.evaluate(() =>
        !!document.querySelector('app-web-player-view :is(app-html-video-player, app-vjs-player, app-art-player)'));

    console.log('4. Back in Media3: on the entry of channel 02, the last one watched');
    await page.evaluate((id) => window.dispatchEvent(new CustomEvent('iptvnator:android-playback-result', {
        detail: { id, result: { started: true, playedMs: 4000, positionMs: 0, durationMs: 0 } },
    })), first?.[1]);
    const focus = () => page.evaluate(() => (document.activeElement?.getAttribute('aria-label') || document.activeElement?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60));
    check(await waitFor(4000, async () => /Group 01 Channel 02/.test(await focus())), `the focus is on it ("${await focus()}")`);
    watching = false;
    await watcher;
    check(!web && most === 0, `no web player and no web connection meanwhile (most at once: ${most})`);

    console.log('5. behind Media3 the page is hidden and its timers are throttled (frozen here)');
    await page.keyboard.press('Enter');
    const reopened = await waitFor(4000, async () => (await sent(page, 'playNative'))[1]);
    check(!!reopened, 'OK opens channel 02 in Media3 again');
    await page.waitForTimeout(1000);
    const freeze = () => page.evaluate(() => {
        window.__frozen = [];
        window.__realTimeout = window.setTimeout;
        window.__realFrame = window.requestAnimationFrame;
        window.setTimeout = (fn, ms, ...rest) => { window.__frozen.push(() => fn(...rest)); return 0; };
        window.requestAnimationFrame = (fn) => { window.__frozen.push(() => fn(performance.now())); return 0; };
    });
    const thaw = () => page.evaluate(() => {
        window.setTimeout = window.__realTimeout;
        window.requestAnimationFrame = window.__realFrame;
        window.__frozen.splice(0).forEach((run) => run());
    });
    await freeze();
    const replacesBefore = (await sent(page, 'replaceNative')).length;
    await step(page, 'up');
    await sleep(600);
    const replaced = (await sent(page, 'replaceNative')).slice(replacesBefore);
    check(replaced.length === 1 && /Channel 03/.test(replaced[0]?.[2]?.title ?? ''),
        `Up still reaches Media3 at once: channel 03 (${replaced.map(([, , x]) => x.title).join(', ') || 'nothing'})`);
    check(await page.evaluate(() => typeof window.__tvShellFlush === 'function'),
        'the app can ask the page to finish its work (window.__tvShellFlush)');

    console.log('6. Back in Media3 right after Up: nothing opens the channel again');
    await step(page, 'up');
    await page.evaluate((id) => window.dispatchEvent(new CustomEvent('iptvnator:android-playback-result', {
        detail: { id, result: { started: true, playedMs: 4000, positionMs: 0, durationMs: 0 } },
    })), reopened?.[1]);
    const playsBefore = (await sent(page, 'playNative')).length;
    await thaw();
    await page.waitForTimeout(3000);
    check((await sent(page, 'playNative')).length === playsBefore, 'after leaving, Media3 is not opened again');
    await context.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
