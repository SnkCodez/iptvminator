/**
 * Back on a live channel (TV layout, bridge simulated), at 1280×720 and 960×540: the channel
 * stops and the screen it was opened from comes back as it was, without the split view (the small
 * player and the small guide), with the focus on the channel that was playing:
 *
 *   a category's channel list      the list of that category
 *   the "All items" grid           the grid
 *   Favorites                      Favorites
 *   Search (opens it in Live TV)   Search, with its results
 *   Media3 (Back closes it)        the same, for the channel Media3 was playing last
 *   an M3U playlist                its channel list
 *   the provider                   never more than one live connection (`/__open-streams`)
 *
 * Uses the mock provider's large catalog (`many`/`pass`).
 *
 *   node tests/tv-live-back.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
const live = async () => (await (await fetch(`${PROVIDER}/__open-streams`)).json()).live;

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

/** What is on screen: fullscreen, the split view's player and guide, the lists, the focus. */
function screen(page) {
    return page.evaluate(() => {
        const a = document.activeElement;
        const shown = (sel) => [...document.querySelectorAll(sel)].some((e) => e.getClientRects().length > 0);
        return {
            full: !!document.fullscreenElement || !!document.querySelector('.tv-shell-fill'),
            player: shown('app-web-player-view'),
            guide: shown('.epg, app-epg-list-view, app-epg-timeline, .live-epg-panel, app-unified-live-epg'),
            rows: shown('button.channel-content'),
            grid: shown('app-grid-list.live-all-items-grid'),
            path: location.pathname,
            focus: a && a !== document.body ? (a.getAttribute('aria-label') || a.innerText || a.tagName).replace(/\s+/g, ' ').trim().slice(0, 70) : '(nothing)',
        };
    });
}

/** The most live connections open at once while `run` runs. */
async function mostOpen(run) {
    let most = 0;
    let watching = true;
    const watcher = (async () => {
        while (watching) {
            most = Math.max(most, await live());
            await sleep(10);
        }
    })();
    await run();
    watching = false;
    await watcher;
    return most;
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

async function openCategory(page, source, name) {
    await open(page, `${source}/live`);
    await page.evaluate((name) => [...document.querySelectorAll('button.category-item')]
        .find((e) => e.innerText.includes(name)).click(), name);
    await page.locator('button.channel-content').first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(500);
}

/** OK on the entry showing `label` (a row or a card). */
async function ok(page, selector, label) {
    await page.evaluate(({ selector, label }) => [...document.querySelectorAll(selector)]
        .find((e) => e.innerText.includes(label))?.focus(), { selector, label });
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
}

const back = (page) => page.evaluate(() => window.__tvShell.back());

/** Back twice on the playing channel, as on the TV; then what the screen settled on. */
async function leave(page, label) {
    await back(page);
    await page.waitForTimeout(400);
    await back(page);
    await waitFor(5000, async () => (await live()) === 0);
    await waitFor(5000, async () => {
        const s = await screen(page);
        return !s.full && !s.player && s.focus.includes(label);
    });
    await page.waitForTimeout(600);
    return screen(page);
}

function report(s, label, list) {
    check(!s.full && !s.player && !s.guide, `no fullscreen, no small player, no small guide (${JSON.stringify({ player: s.player, guide: s.guide })})`);
    check(list(s), `the list it was opened from (${JSON.stringify({ rows: s.rows, grid: s.grid, path: s.path })})`);
    check(s.focus.includes(label), `the focus on "${label}" ("${s.focus}")`);
}

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    // The TV app's bridge; Media3 off unless a step turns it on.
    await context.addInitScript(() => {
        window.__shellMessages = [];
        window.TvShell = { postMessage: (message) => window.__shellMessages.push(JSON.parse(message)) };
        window.iptvnatorAndroidPlaybackEnabled = localStorage.getItem('test-media3') === '1';
    });
    const page = await context.newPage();
    const source = await addSource(page);

    const most = await mostOpen(async () => {
        console.log('1. a category\'s channel list');
        await openCategory(page, source, 'Live Group 02');
        await ok(page, 'button.channel-content', 'Live Group 02 Channel 03');
        await waitFor(6000, async () => (await live()) === 1 && (await screen(page)).full);
        let s = await leave(page, 'Live Group 02 Channel 03');
        report(s, 'Live Group 02 Channel 03', (x) => x.rows && x.path.endsWith('/live'));
        await page.keyboard.press('Enter');
        check(await waitFor(6000, async () => (await live()) === 1 && (await screen(page)).full), 'OK plays the channel again, in fullscreen');
        s = await leave(page, 'Live Group 02 Channel 03');
        check(!s.player && s.focus.includes('Channel 03'), 'and Back leaves it the same way');

        console.log('2. the "All items" grid');
        await open(page, `${source}/live`);
        await ok(page, 'mat-card', 'Live Group 01 Channel 03');
        await waitFor(6000, async () => (await live()) === 1 && (await screen(page)).full);
        s = await leave(page, 'Live Group 01 Channel 03');
        report(s, 'Live Group 01 Channel 03', (x) => x.grid && !x.rows);

        console.log('3. Favorites');
        await openCategory(page, source, 'Live Group 01');
        await page.evaluate(() => {
            let row = [...document.querySelectorAll('button.channel-content')].find((e) => e.innerText.includes('Live Group 01 Channel 02'));
            while (row && !row.querySelector('button[aria-label="Favorite"]')) row = row.parentElement;
            row?.querySelector('button[aria-label="Favorite"]').click();
        });
        await page.waitForTimeout(400);
        await open(page, '/workspace/global-favorites');
        await page.locator('button.channel-content').first().waitFor({ timeout: 8000 }).catch(() => {});
        await ok(page, 'button.channel-content', 'Live Group 01 Channel 02');
        await waitFor(6000, async () => (await live()) === 1 && (await screen(page)).full);
        s = await leave(page, 'Live Group 01 Channel 02');
        report(s, 'Live Group 01 Channel 02', (x) => x.rows && x.path.endsWith('/global-favorites'));

        console.log('4. Search (the channel opens in Live TV)');
        await open(page, `${source}/search`);
        await page.evaluate(() => document.querySelector('input[type="search"]')?.focus());
        await page.keyboard.type('Channel 07', { delay: 30 });
        await page.keyboard.press('Enter');
        await waitFor(6000, async () => (await screen(page)).focus.includes('Channel 07'));
        await page.keyboard.press('Enter');
        await waitFor(6000, async () => (await live()) === 1 && (await screen(page)).full);
        check((await screen(page)).path.endsWith('/live'), 'OK opened it in Live TV');
        s = await leave(page, 'Channel 07');
        report(s, 'Channel 07', (x) => x.path.endsWith('/search'));
    });
    check(most === 1, `never more than one live connection (most at once: ${most})`);

    console.log('5. Media3: Back closes it, after a channel change');
    await page.evaluate(() => localStorage.setItem('test-media3', '1'));
    await openCategory(page, source, 'Live Group 02');
    await ok(page, 'button.channel-content', 'Live Group 02 Channel 03');
    const sent = (name) => page.evaluate((name) => window.__shellMessages.filter(([n]) => n === name), name);
    const native = await waitFor(4000, async () => (await sent('playNative'))[0]);
    check(!!native, 'the channel opens in Media3');
    await page.waitForTimeout(800);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('iptvnator:android-channel-step', { detail: { direction: 'up' } })));
    check(!!(await waitFor(4000, async () => (await sent('replaceNative'))[0])), 'Up in Media3: channel 04');
    await page.evaluate((id) => window.dispatchEvent(new CustomEvent('iptvnator:android-playback-result', {
        detail: { id, result: { started: true, playedMs: 4000, positionMs: 0, durationMs: 0 } },
    })), native?.[1]);
    await waitFor(5000, async () => (await screen(page)).focus.includes('Channel 04'));
    await page.waitForTimeout(600);
    report(await screen(page), 'Live Group 02 Channel 04', (x) => x.rows && x.path.endsWith('/live'));
    await page.evaluate(() => localStorage.removeItem('test-media3'));
    await context.close();

    console.log('6. an M3U playlist');
    const m3u = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    await m3u.addInitScript(() => {
        window.TvShell = { postMessage: () => {} };
        window.iptvnatorAndroidPlaybackEnabled = false;
    });
    const list = await m3u.newPage();
    await open(list, '/workspace/sources');
    await list.getByRole('button', { name: 'Add M3U', exact: true }).click();
    await list.locator('mat-dialog-container input').first().fill(`${PROVIDER}/sample.m3u`);
    await list.locator('mat-dialog-container').getByRole('button', { name: /Add playlist/i }).click();
    await list.locator('button.channel-content').first().waitFor({ timeout: 10000 });
    await list.waitForTimeout(800);
    await ok(list, 'button.channel-content', 'News 2');
    await waitFor(6000, async () => (await screen(list)).full);
    const left = await leave(list, 'News 2');
    report(left, 'News 2', (x) => x.rows && x.path.endsWith('/all'));
    await m3u.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
