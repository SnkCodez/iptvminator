/**
 * An M3U playlist on the TV (TV layout, bridge simulated, Media3 available), with each web player
 * chosen in Settings → TV player, at 1280×720 and 960×540:
 *
 *   OK on a live channel        the chosen engine plays it (HTML5, ArtPlayer or Video.js), not the
 *                               hidden desktop "player" setting; in fullscreen at once
 *   Up / Down on the picture    the next / previous channel, still in fullscreen, with the card
 *   Back twice                  the channel stops (no connection left)
 *   the provider                never sees more than one live connection (`/__open-streams`)
 *
 * Regression: the M3U page handed the web player view the desktop choice, which beat the TV's own
 * (a PC's Video.js on every TV). The playlist is synthetic: five channels on the mock provider's
 * counted live route (`many`/`pass`), only their connections counted. As in tv-live-zapping.mjs,
 * the mock's stream has no picture Chromium can decode, so the page is told it plays; the
 * connections to the provider are real. The URLs end in .m3u8: with .ts, mpegts.js rejects the
 * mock's bytes (not real MPEG-TS) with a fatal error.
 *
 *   node tests/tv-m3u-players.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
const ENGINES = { html5: 'app-html-video-player', artplayer: 'app-art-player', videojs: 'app-vjs-player' };

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** This playlist's open connections only (ids 9900x): another test on the same mock does not count. */
const streams = async () => {
    const all = await (await fetch(`${PROVIDER}/__open-streams`)).json();
    const requests = all.requests.filter((r) => /[/]9900[0-9][.]/.test(r.path));
    return { live: requests.length, requests };
};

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

/** The stream id the provider is sending, once exactly one connection is open ('' if none in time). */
const playing = (ms, other) => waitFor(ms, async () => {
    const { live, requests } = await streams();
    const id = live === 1 ? requests[0].path.replace(/^.*[/]/, '').replace(/[.][a-z0-9]+$/, '') : '';
    return id !== other ? id : '';
});

function playlist() {
    const lines = ['#EXTM3U'];
    for (let i = 1; i <= 5; i++) {
        lines.push(`#EXTINF:-1 tvg-id="synthetic-${i}" group-title="Synthetic Group",Synthetic Live ${i}`);
        lines.push(`${PROVIDER}/live/many/pass/9900${i}.m3u8`);
    }
    return lines.join('\n') + '\n';
}

function state(page) {
    return page.evaluate((engines) => {
        const view = document.querySelector('app-web-player-view');
        const strip = document.querySelector('.tv-shell-channel-strip');
        const engine = view && Object.keys(engines).find((id) => view.querySelector(engines[id]));
        return {
            engine: engine || '',
            full: !!document.fullscreenElement || !!document.querySelector('.tv-shell-fill'),
            bar: !!document.querySelector('app-web-player-view .player-controls__bar--visible'),
            strip: strip ? (strip.getAttribute('data-title') || '').replace(/[\s]+/g, ' ').trim() : '',
        };
    }, ENGINES);
}

async function open(page, path) {
    await page.goto(URL_ + path, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!window.__tvShell && !!document.querySelector('.app-rail a[href]'));
    await page.waitForTimeout(1500);
}

async function chooseTvPlayer(page, player) {
    await open(page, '/workspace/settings/playback');
    await page.locator('[data-test-id="select-tv-player"]').click();
    await page.locator(`mat-option[data-test-id="${player}"]`).click();
    // Settings save themselves: let the (zoneless) page paint once, then wait until it is written.
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r))));
    await page.waitForFunction(() => document.querySelector('form[data-settings-saved]')?.getAttribute('data-settings-saved') === 'true');
}

async function addPlaylist(page) {
    await open(page, '/workspace/sources');
    await page.getByRole('button', { name: 'Add playlist' }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: /Raw m3u text/i }).click();
    await dialog.getByLabel('Insert m3u(8) playlist as text').fill(playlist());
    await Promise.all([
        page.waitForURL(/[/]workspace[/]playlists[/].+[/]all$/, { timeout: 20000 }),
        dialog.getByRole('button', { name: 'Add playlist', exact: true }).click(),
    ]);
    await page.locator('[data-test-id="channel-item"]').first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(500);
}

/** One press; returns once the card names another channel, with the new stream. */
async function step(page, press, from) {
    const old = (await state(page)).strip;
    await press();
    const s = await waitFor(4000, async () => {
        const now = await state(page);
        return now.strip && now.strip !== old ? now : null;
    });
    const id = await playing(6000, from);
    return { ...(s ?? (await state(page))), id };
}

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    for (const player of Object.keys(ENGINES)) {
        console.log(`\n######## ${width}×${height} · ${player}`);
        const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
        await context.addInitScript(() => {
            window.TvShell = { postMessage: () => {} };
            window.iptvnatorAndroidPlaybackEnabled = true;
            const started = new WeakSet();
            setInterval(() => {
                const video = document.querySelector('app-web-player-view video');
                if (!video) return;
                if (!started.has(video)) {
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
        await chooseTvPlayer(page, player);
        await addPlaylist(page);

        let most = 0;
        let watching = true;
        const watcher = (async () => {
            while (watching) {
                most = Math.max(most, (await streams()).live);
                await sleep(10);
            }
        })();

        await page.evaluate(() => {
            const item = [...document.querySelectorAll('[data-test-id="channel-item"]')]
                .find((e) => /Synthetic Live 2/.test(e.innerText));
            (item?.matches('button') ? item : item?.querySelector('button'))?.focus();
        });
        await page.waitForTimeout(250);
        await page.keyboard.press('Enter');
        const first = await playing(8000);
        await page.waitForTimeout(800);
        let s = await state(page);
        check(s.engine === player, `OK: ${player} plays the channel (engine: ${s.engine || 'none'})`);
        check(first === '99002' && s.full, `in fullscreen at once, one connection (stream ${first || 'none'})`);
        await waitFor(8000, async () => !(await state(page)).bar);

        s = await step(page, () => page.keyboard.press('ArrowUp'), first);
        check(/Synthetic Live 3$/.test(s.strip) && s.id === '99003', `Up: the next channel ("${s.strip}", stream ${s.id || 'none'})`);
        check(s.full && s.engine === player, `still in fullscreen, still ${player} (${s.engine || 'none'})`);
        await waitFor(8000, async () => !(await state(page)).bar);

        // As the APK forwards a key in fullscreen (MainActivity.forwardToPage).
        s = await step(page, () => page.evaluate(() => {
            window.__tvShell.key('keydown', 'ArrowDown');
            window.__tvShell.key('keyup', 'ArrowDown');
        }), '99003');
        check(/Synthetic Live 2$/.test(s.strip) && s.id === '99002', `Down: back to the previous one ("${s.strip}", stream ${s.id || 'none'})`);
        check(s.full, 'still in fullscreen');

        await page.evaluate(() => window.__tvShell.back());
        await page.waitForTimeout(400);
        await page.evaluate(() => window.__tvShell.back());
        check(await waitFor(4000, async () => (await streams()).live === 0), 'Back twice: the channel stops (no connection left)');
        watching = false;
        await watcher;
        check(most === 1, `never more than one live connection (most at once: ${most})`);
        await context.close();
    }
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
