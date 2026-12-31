/**
 * Up/Down on a live channel in fullscreen with the web player (TV layout, bridge simulated, Media3
 * off), at 1280×720 and 960×540, as on an ordinary TV:
 *
 *   Up / Down on the picture        the next / previous channel of the same category, still in
 *                                   fullscreen, without showing the controls; the list wraps
 *   the strip                       the new channel's number and name for a few seconds
 *   OK                              shows the controls; with them up, Up/Down move between them
 *   Back twice                      leaves the channel, on the entry of the channel last watched
 *   a movie                         unchanged: Up/Down show the controls
 *   Favorites                       Up/Down follow the favorites list
 *   the provider                    never sees more than one live connection: the old one closes
 *                                   before the new one opens (`/__open-streams`)
 *
 * Media3's side is covered by tv-media3-live.mjs. Uses the mock provider's large catalog
 * (`many`/`pass`).
 *
 *   node tests/tv-live-zapping.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
const streams = async () => (await fetch(`${PROVIDER}/__open-streams`)).json();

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

function state(page) {
    return page.evaluate(() => {
        const a = document.activeElement;
        const strip = document.querySelector('.tv-shell-channel-strip');
        return {
            full: !!document.fullscreenElement || !!document.querySelector('.tv-shell-fill'),
            bar: !!document.querySelector('app-web-player-view .player-controls__bar--visible'),
            // The card's "4. Name" (its circle and programme line are tv-channel-card.mjs's).
            strip: strip ? (strip.getAttribute('data-title') || '').replace(/\s+/g, ' ').trim() : '',
            onControls: !!a && !!a.closest('.player-controls__bar'),
            focus: a && a !== document.body ? (a.getAttribute('aria-label') || a.innerText || a.tagName).replace(/\s+/g, ' ').trim().slice(0, 60) : '(nothing)',
        };
    });
}

/** The channel the provider is sending, once exactly one connection is open ('' if none in time). */
const playing = (ms, other) => waitFor(ms, async () => {
    const { live, requests } = await streams();
    // The player may try the same channel as .m3u8 and then as .ts.
    const path = live === 1 ? requests[0].path.replace(/\.\w+$/, '') : '';
    return path !== other ? path : '';
});

/** The most live connections open at once while `run` runs. */
async function mostOpen(run) {
    let most = 0;
    let watching = true;
    const watcher = (async () => {
        while (watching) {
            most = Math.max(most, (await streams()).live);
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

const back = (page) => page.evaluate(() => window.__tvShell.back());

/** OK on a channel row: it plays in fullscreen; waits until its controls hid by themselves. */
async function playChannel(page, label) {
    await page.evaluate((label) => [...document.querySelectorAll('button.channel-content')]
        .find((e) => e.innerText.includes(label))?.focus(), label);
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
    await waitFor(6000, async () => (await state(page)).full);
    const path = await playing(6000);
    await waitFor(8000, async () => !(await state(page)).bar);
    return path;
}

/** One press; returns the state as soon as the strip names another channel, and the new stream. */
async function zap(page, key, from) {
    const old = (await state(page)).strip;
    await page.keyboard.press(key);
    const strip = await waitFor(4000, async () => {
        const s = await state(page);
        return s.strip !== old && /^\d+\. .*Channel \d+/.test(s.strip) ? s : null;
    });
    const path = await playing(6000, from);
    return { ...(strip ?? (await state(page))), path };
}

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    // The TV app's bridge, with Media3 off: the web player plays, as when HTML is chosen.
    await context.addInitScript(() => {
        window.TvShell = { postMessage: () => {} };
        window.iptvnatorAndroidPlaybackEnabled = false;
        // The mock's live stream has no picture Chromium can decode: say it plays, so the controls
        // hide by themselves as on the TV. The connections to the provider are real.
        const started = new WeakSet();
        setInterval(() => {
            const video = document.querySelector('app-web-player-view video');
            if (!video || video.closest('app-portal-inline-player')) return;
            if (!started.has(video)) {
                // A slow provider (set by the test): the new channel starts this many ms later.
                video.__seenAt = video.__seenAt || performance.now();
                if (performance.now() - video.__seenAt < (window.__startDelayMs || 0)) return;
                started.add(video);
                const since = performance.now();
                Object.defineProperty(video, 'paused', { configurable: true, get: () => false });
                Object.defineProperty(video, 'currentTime', { configurable: true, get: () => (performance.now() - since) / 1000, set: () => {} });
                Object.defineProperty(video, 'readyState', { configurable: true, get: () => 4 });
                for (const type of ['loadeddata', 'canplay', 'playing']) video.dispatchEvent(new Event(type));
            }
            video.dispatchEvent(new Event('timeupdate'));
        }, 250);
    });
    const page = await context.newPage();
    const source = await addSource(page);

    // A category (not "All"): its first and last channels are the ends of the list.
    await openCategory(page, source, 'Live Group 02');
    const rows = await page.evaluate(() => [...document.querySelectorAll('button.channel-content')]
        .map((e) => e.innerText.match(/Live Group \d+ Channel \d+/)?.[0]).filter(Boolean));
    check(rows.length > 3 && rows.every((c) => c.includes('Group 02')), `the category "Live Group 02" is open (${rows.length} rows drawn)`);

    console.log('1. Up: the next channel; Down: the previous one');
    const most = await mostOpen(async () => {
        const first = await playChannel(page, 'Live Group 02 Channel 01');
        check(!!first && !(await state(page)).bar, 'channel 01 plays in fullscreen, controls hidden');

        let s = await zap(page, 'ArrowUp', first);
        check(/Group 02 Channel 02$/.test(s.strip), `Up: the strip shows the next channel's number and name ("${s.strip}")`);
        check(!!s.path && s.path !== first, `and the provider sends another stream (${first} → ${s.path})`);
        check(s.full && !s.onControls, 'still in fullscreen, the focus not on the controls');
        const second = s.path;
        check(await waitFor(8000, async () => (await state(page)).strip === ''), 'the strip goes away by itself');

        s = await zap(page, 'ArrowDown', second);
        check(/Group 02 Channel 01$/.test(s.strip) && s.path === first, `Down: back to channel 01 ("${s.strip}")`);

        console.log('2. the ends of the category: the list wraps');
        s = await zap(page, 'ArrowDown', first);
        const last = s.path;
        check(/Group 02 Channel (?!01)\d+$/.test(s.strip), `Down on the first channel: the last of the category ("${s.strip}")`);
        const lastName = s.strip.replace(/^\d+\. /, '');
        s = await zap(page, 'ArrowUp', last);
        check(/Group 02 Channel 01$/.test(s.strip) && s.path === first, `Up on the last one (${lastName}): the first again ("${s.strip}")`);

        console.log('3. hurried presses, and a held key');
        for (let i = 0; i < 6; i++) {
            await page.keyboard.press('ArrowUp');
            await page.waitForTimeout(120);
        }
        await page.waitForTimeout(1500);
        s = await state(page);
        check(!!(await playing(4000)) && s.full && /Channel 07$/.test(s.strip), `six quick presses: six channels on, still in fullscreen ("${s.strip}")`);
        // As the app forwards a held key in fullscreen: repeated keydowns without \`repeat\`.
        await page.evaluate(async () => {
            for (let i = 0; i < 10; i++) {
                window.__tvShell.key('keydown', 'ArrowUp');
                await new Promise((resolve) => setTimeout(resolve, 50));
            }
            window.__tvShell.key('keyup', 'ArrowUp');
        });
        await page.waitForTimeout(1500);
        s = await state(page);
        check(/Channel 08$/.test(s.strip), `a held Up moves one channel ("${s.strip}")`);

        console.log('3b. a slow channel: Up and Down while it is still loading');
        await waitFor(8000, async () => !(await state(page)).bar);
        await page.evaluate(() => { window.__startDelayMs = 6000; });
        let from = await playing(3000);
        s = await zap(page, 'ArrowUp', from);
        const loadingFocus = (await state(page)).focus;
        await page.waitForTimeout(1500);
        from = await playing(3000);
        s = await zap(page, 'ArrowUp', from);
        check(!!s.path && s.path !== from, `Up while the channel loads changes it again ("${s.strip}", focus was "${loadingFocus}")`);
        await page.waitForTimeout(1500);
        from = await playing(3000);
        s = await zap(page, 'ArrowDown', from);
        check(!!s.path && s.path !== from, `and so does Down ("${s.strip}")`);
        await page.evaluate(() => { window.__startDelayMs = 0; });
        await waitFor(10000, async () => !(await state(page)).bar);

        // 270 ms is the slowest rhythm SnkCodez measured on the TV Box S remote (build 22).
        for (const [label, apart] of [['3c', 200], ['3d', 270]]) {
            console.log(`${label}. presses ${apart} ms apart: only the channel they end on opens`);
            await waitFor(8000, async () => !(await state(page)).bar);
            const startStrip = (await state(page)).strip;
            const opened = (await streams()).channels.length;
            for (let i = 0; i < 4; i++) {
                await page.keyboard.press('ArrowUp');
                await page.waitForTimeout(apart);
            }
            await page.waitForTimeout(2000);
            const ids = (await streams()).channels.slice(opened).filter((id, i, all) => id !== all[i - 1]);
            s = await state(page);
            check(ids.length === 1, `the provider saw one new channel, not the ones in between (${ids.join(', ') || 'none'})`);
            check(!!(await playing(4000)) && s.full, `it plays, in fullscreen ("${startStrip}" → "${s.strip}")`);
            await waitFor(10000, async () => !(await state(page)).bar);
        }

        console.log('4. OK shows the controls; with them up, the arrows move between them');
        await waitFor(8000, async () => !(await state(page)).bar);
        const before = await playing(3000);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(500);
        s = await state(page);
        check(s.bar && s.onControls, `OK: the controls, with the focus on them ("${s.focus}")`);
        for (const key of ['ArrowUp', 'ArrowDown', 'ArrowRight']) await page.keyboard.press(key);
        await page.waitForTimeout(1200);
        check((await playing(2000)) === before, 'Up/Down with the controls up do not change the channel');
        await waitFor(8000, async () => !(await state(page)).bar);
        s = await zap(page, 'ArrowUp', before);
        check(!!s.path && s.path !== before, `once they hide, Up changes the channel again ("${s.strip}")`);

        console.log('4b. controls open: Back closes them and Up changes the channel at once');
        await waitFor(8000, async () => !(await state(page)).bar);
        const third = await playing(3000);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(500);
        check((await state(page)).bar, 'OK opened the controls');
        await back(page);
        const note = await page.evaluate(() => document.querySelector('.tv-shell-timeline-note')?.textContent ?? '');
        const closed = await waitFor(800, async () => !(await state(page)).bar);
        check(!!closed && (await state(page)).full, 'the first Back closes the controls, still in fullscreen');
        check(/Back again|Atrás otra vez/.test(note), `with "press Back again to exit" ("${note}")`);
        s = await zap(page, 'ArrowUp', third);
        check(!!s.path && s.path !== third && !s.onControls, `right after it, Up changes the channel ("${s.strip}")`);

        console.log('4c. controls hidden: the first Back does not show them');
        await waitFor(8000, async () => !(await state(page)).bar);
        await back(page);
        await page.waitForTimeout(600);
        check(!(await state(page)).bar && (await state(page)).full, 'no controls after the first Back, still in fullscreen');

        console.log('5. Back twice: on the entry of the channel last watched');
        const name = s.strip.replace(/^\d+\. /, '');
        await back(page);
        check(await waitFor(4000, async () => (await streams()).live === 0), 'the channel stops (no connection left)');
        const landed = await waitFor(4000, async () => {
            const now = await state(page);
            return !now.full && now.focus.includes(name) ? now : null;
        });
        check(!!landed, `the focus is on "${name}" ("${(await state(page)).focus}")`);
        await page.keyboard.press('Enter');
        check((await playing(6000)) === s.path, 'OK plays that channel again');
        await back(page);
        await page.waitForTimeout(400);
        await back(page);
        await waitFor(4000, async () => (await streams()).live === 0);
    });
    check(most === 1, `never more than one live connection (most at once: ${most})`);

    console.log('6. Favorites: Up/Down follow the list');
    await openCategory(page, source, 'Live Group 01');
    for (const label of ['Live Group 01 Channel 02', 'Live Group 01 Channel 05']) {
        await page.evaluate((label) => {
            let row = [...document.querySelectorAll('button.channel-content')].find((e) => e.innerText.includes(label));
            while (row && !row.querySelector('button[aria-label="Favorite"]')) row = row.parentElement;
            row?.querySelector('button[aria-label="Favorite"]').click();
        }, label);
        await page.waitForTimeout(300);
    }
    await open(page, '/workspace/global-favorites');
    await page.locator('button.channel-content').first().waitFor({ timeout: 8000 }).catch(() => {});
    const mostFavorites = await mostOpen(async () => {
        const label = await page.evaluate(() => {
            const row = [...document.querySelectorAll('button.channel-content')]
                .find((e) => /Live Group 01 Channel 0[25]/.test(e.innerText));
            return row?.innerText.match(/Live Group 01 Channel 0[25]/)?.[0] ?? '';
        });
        check(!!label, `the favorites list shows the channels ("${label}")`);
        const first = await playChannel(page, label);
        let s = await zap(page, 'ArrowUp', first);
        s = { ...(await state(page)), path: s.path };
        check(!!s.path && s.path !== first && /Channel 0[25]$/.test(s.strip) && !s.strip.includes(label),
            `Up: the other favorite ("${s.strip}")`);
        await back(page);
        await page.waitForTimeout(400);
        await back(page);
        await waitFor(4000, async () => (await streams()).live === 0);
    });
    check(mostFavorites === 1, `one live connection at most (${mostFavorites})`);

    console.log('7. a movie: unchanged');
    await open(page, `${source}/vod/1201/120103`);
    await page.evaluate((sel) => document.querySelector(sel)?.focus(), PLAY_BUTTON);
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
    await waitFor(8000, async () => (await state(page)).full);
    await page.waitForTimeout(1500);
    await page.evaluate(() => document.querySelector('app-web-player-view video')?.focus());
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(500);
    const movie = await state(page);
    check(movie.full && movie.bar && movie.onControls && !movie.strip, `Up shows the controls ("${movie.focus}"), no strip`);
    await context.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
