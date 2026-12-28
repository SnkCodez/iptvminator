/**
 * Media3 as the TV's default player (TV layout), at 1280×720 and 960×540:
 *
 *   OK on a channel / Play            the stream goes to Media3 (`playNative`), the web player
 *                                     never loads it: the provider sees no web connection
 *   Back in Media3                    a channel stays stopped with the focus on it (OK opens it
 *                                     in Media3 again); a movie closes and lands on Play; the
 *                                     web player never loads the stream
 *   Media3 fails                      the HTML player plays it with a short notice (toast);
 *                                     never more than one connection to the provider
 *   Settings → Playback → TV player   lists Media3, HTML, Video.js and ArtPlayer; choosing HTML
 *                                     plays in the web player and never calls Media3
 *   PC / browser (no TV bridge)       unchanged: the web player, no Media3
 *
 * The Android bridge is simulated: `window.TvShell` records the messages and the test answers
 * like the app (`iptvnator:android-playback-result`). Uses the mock provider's large catalog
 * (`many`/`pass`), whose live channels keep the connection open (counted at /__open-streams).
 *
 *   node tests/tv-media3-default.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
const WEB_ENGINES = 'app-web-player-view :is(app-html-video-player, app-vjs-player, app-art-player)';

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function openStreams() {
    const res = await fetch(`${PROVIDER}/__open-streams`);
    return (await res.json()).live;
}

/** Samples the provider's open connections until stopped; `max` is the most seen at once. */
function connectionWatch() {
    const watch = { max: 0, running: true };
    watch.done = (async () => {
        while (watch.running) {
            watch.max = Math.max(watch.max, await openStreams());
            await sleep(50);
        }
    })();
    watch.stop = async () => {
        watch.running = false;
        await watch.done;
        return watch.max;
    };
    return watch;
}

/** The Android TV app's bridge, simulated: it records what the web app sends. */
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

/** What the web player shows: an engine mounted, and the source of its video. */
function web(page) {
    return page.evaluate((engines) => {
        const video = document.querySelector('app-web-player-view video');
        return {
            engine: !!document.querySelector(engines),
            html: !!document.querySelector('app-web-player-view app-html-video-player'),
            src: video ? video.currentSrc || video.getAttribute('src') || '' : '',
        };
    }, WEB_ENGINES);
}

/** Media3's answer when it closes (`started` + position: Back; `failed`: it could not play). */
function answer(page, result) {
    return page.evaluate((result) => {
        const id = window.__shellMessages.filter(([name]) => name === 'playNative').at(-1)?.[1];
        window.dispatchEvent(new CustomEvent('iptvnator:android-playback-result', { detail: { id, result } }));
    }, result);
}

/** The focused element, and whether the player view or its "return to web player" panel is shown. */
function shown(page) {
    return page.evaluate(() => {
        const a = document.activeElement;
        const view = document.querySelector('app-web-player-view');
        return {
            focus: a && a !== document.body ? (a.getAttribute('aria-label') || a.innerText || a.tagName).replace(/\s+/g, ' ').trim().slice(0, 50) : '(nothing)',
            view: !!document.querySelector('app-portal-inline-player app-web-player-view'),
            panel: /Return to web player/.test(view?.innerText ?? ''),
        };
    });
}

/** Opens the player's gear panel; returns the "Player" group's ids and the marked one. */
async function openGearPlayers(page) {
    await page.evaluate(() => {
        if (document.querySelector('[data-test-id="player-settings-player"]')) return;
        const view = document.querySelector('app-web-player-view');
        view?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
        view?.querySelector('.player-controls__tune')?.click();
    });
    await page.locator('[data-test-id="player-settings-player"]').waitFor({ timeout: 4000 }).catch(() => {});
    return page.evaluate(() => {
        const buttons = [...document.querySelectorAll('[data-test-id="player-settings-player"] [data-player]')];
        return {
            ids: buttons.map((b) => b.getAttribute('data-player')),
            selected: buttons.find((b) => b.classList.contains('player-settings__option--selected'))?.getAttribute('data-player') ?? null,
        };
    });
}

/** Back from the app, as on the TV; leaving fullscreen playback takes two. */
async function backTwice(page) {
    await page.evaluate(() => window.__tvShell.back());
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__tvShell.back());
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

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    await context.addInitScript(tvBridge);
    const page = await context.newPage();
    const source = await addSource(page);

    console.log('1. a live channel goes straight to Media3; the web player never loads it');
    await open(page, `${source}/live`);
    check(await focus(page, 'mat-card', /Live Group 01 Channel 03/), 'channel 03 is focused');
    let watch = connectionWatch();
    await page.keyboard.press('Enter');
    const native = await waitFor(4000, async () => (await sent(page, 'playNative'))[0]);
    check(!!native, 'OK sends the channel to Media3 (playNative)');
    check(native?.[2]?.live === true && /\/live\//.test(native?.[2]?.url ?? ''), 'it is the live stream');
    await page.waitForTimeout(2000);
    let w = await web(page);
    check(!w.engine && !w.src, 'no web engine is mounted, no video source is set');
    check((await watch.stop()) === 0, 'the provider saw no web connection while Media3 had the channel');

    console.log('2. Back in Media3: the channel stays stopped, focus on it; OK opens it in Media3 again');
    watch = connectionWatch();
    await answer(page, { started: true, playedMs: 5000, positionMs: 0, durationMs: 0 });
    let s = await waitFor(4000, async () => { const s = await shown(page); return /Channel 03/.test(s.focus) && !s.panel ? s : null; });
    check(!!s, 'focus is back on channel 03, with no "return to web player" panel' + (s ? '' : ` (${JSON.stringify(await shown(page))})`));
    await page.waitForTimeout(1500);
    w = await web(page);
    check(!w.engine && !w.src && (await watch.stop()) === 0, 'the web player does not start the channel: no connection');
    await page.keyboard.press('Enter');
    const again = await waitFor(4000, async () => (await sent(page, 'playNative'))[1]);
    check(!!again && /\/live\//.test(again[2]?.url ?? ''), 'OK on the channel opens it in Media3 again');

    console.log('3. Media3 fails: the HTML player plays it, with a notice; one connection at most');
    watch = connectionWatch();
    await answer(page, { failed: true, positionMs: 0, durationMs: 0 });
    const toast = await waitFor(3000, async () => (await sent(page, 'toast'))[0]);
    check(/Media3/.test(toast?.[1] ?? ''), `a short notice is shown ("${toast?.[1] ?? ''}")`);
    w = await waitFor(6000, async () => { const s = await web(page); return s.html && s.src ? s : null; });
    check(!!w, 'the HTML player plays the channel');
    await waitFor(4000, async () => (await openStreams()) >= 1);
    await page.waitForTimeout(2000);
    check((await sent(page, 'playNative')).length === 2, 'Media3 is not called again for that channel');
    const most = await watch.stop();
    check(most === 1, `never more than one connection to the provider (most at once: ${most})`);
    // With the bridge, Back comes from the app (no F9 emulation), as on the TV; twice to leave.
    await backTwice(page);
    check(await waitFor(4000, async () => (await openStreams()) === 0), 'Back closes it: no connection left');

    console.log('4. a movie: Play goes straight to Media3, never to the web player; Back returns to Play');
    await open(page, `${source}/vod/1201/120103`);
    await page.waitForTimeout(1200);
    check(await focus(page, PLAY_BUTTON), 'the movie\'s Play button is focused');
    await page.keyboard.press('Enter');
    // Each page load starts a new list of bridge messages.
    const movie = await waitFor(4000, async () => (await sent(page, 'playNative'))[0]);
    check(!!movie && movie[2]?.live === false, 'Play sends the movie to Media3');
    await page.waitForTimeout(1500);
    w = await web(page);
    check(!w.engine && !w.src, 'no web engine is mounted for the movie');
    await answer(page, { started: true, playedMs: 6000, positionMs: 60000, durationMs: 600000 });
    s = await waitFor(4000, async () => { const s = await shown(page); return !s.view && /Play|Continue|Reanudar|Seguir/.test(s.focus) ? s : null; });
    check(!!s, 'Back in Media3 closes the movie\'s player and lands on Play' + (s ? ` ("${s.focus}")` : ` (${JSON.stringify(await shown(page))})`));
    w = await web(page);
    check(!w.engine && !w.src, 'the web player never loads the movie');

    console.log('5. Settings → Playback → TV player: the four players; HTML plays in the web player');
    await open(page, '/workspace/settings/playback');
    const select = page.locator('[data-test-id="select-tv-player"]');
    check(await select.isVisible(), 'the TV player choice is shown');
    check(!(await page.locator('[data-setting-id="video-player"]').isVisible()), 'the PC video player choice is not shown on the TV');
    await select.click();
    const options = await page.locator('mat-option').allInnerTexts();
    check(options.length === 4 && /Media3/.test(options[0]), `Media3 first, then the web players (${options.join(' | ')})`);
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
    await open(page, `${source}/vod/1201/120103`);
    const before = (await sent(page, 'playNative')).length;
    await page.waitForTimeout(1200);
    await focus(page, PLAY_BUTTON);
    await page.keyboard.press('Enter');
    w = await waitFor(6000, async () => { const s = await web(page); return s.html && s.src ? s : null; });
    check(!!w, 'with HTML chosen, the movie plays in the HTML player');
    check((await sent(page, 'playNative')).length === before, 'and Media3 is never called');

    console.log('6. no "Playback options" bubble; the gear\'s "Player" group moves the video');
    check(!(await page.locator('app-web-player-view .web-player-android-actions, [data-tv-player-menu]').count()),
        'there is no floating "Playback options" bubble');
    let group = await openGearPlayers(page);
    check(group.ids.join() === 'media3,html5,artplayer,videojs' && group.selected === 'html5',
        `the gear lists the players, HTML marked (${group.ids.join(', ')}; marked: ${group.selected})`);
    await page.locator('[data-test-id="player-settings-player"] [data-player="artplayer"]').click();
    w = await waitFor(6000, async () => page.evaluate(() => {
        const video = document.querySelector('app-web-player-view app-art-player video');
        return !!video && !!(video.currentSrc || video.getAttribute('src'));
    }));
    check(!!w && !(await web(page)).html, 'choosing ArtPlayer moves the movie to ArtPlayer');

    console.log('7. a channel moved between players: never more than one connection');
    await open(page, `${source}/live`);
    await focus(page, 'mat-card', /Live Group 01 Channel 03/);
    watch = connectionWatch();
    await page.keyboard.press('Enter');
    w = await waitFor(6000, async () => { const s = await web(page); return s.html && s.src ? s : null; });
    check(!!w, 'with HTML chosen, the channel plays in HTML');
    await waitFor(4000, async () => (await openStreams()) >= 1);
    await openGearPlayers(page);
    await page.locator('[data-test-id="player-settings-player"] [data-player="videojs"]').click();
    w = await waitFor(6000, async () => page.evaluate(() => !!document.querySelector('app-web-player-view app-vjs-player')));
    check(!!w, 'the gear moves the channel to Video.js');
    await page.waitForTimeout(2500);
    await openGearPlayers(page);
    const nativeBefore = (await sent(page, 'playNative')).length;
    await page.locator('[data-test-id="player-settings-player"] [data-player="media3"]').click();
    check(!!(await waitFor(4000, async () => (await sent(page, 'playNative')).length > nativeBefore)),
        'the gear moves the channel to Media3');
    check(await waitFor(4000, async () => (await openStreams()) === 0 && !(await web(page)).engine),
        'the web player lets go of the channel when Media3 takes it');
    await answer(page, { started: true, playedMs: 4000, positionMs: 0, durationMs: 0, switchTo: 'html5' });
    w = await waitFor(6000, async () => { const s = await web(page); return s.html && s.src ? s : null; });
    check(!!w, 'Media3\'s "Player" menu (HTML) brings the channel back to the HTML player' + (w ? '' : ` (${await page.evaluate(() => {
        const view = document.querySelector('app-web-player-view');
        return [...(view?.querySelectorAll('app-html-video-player, app-vjs-player, app-art-player') ?? [])].map((e) => e.tagName).join() +
            ' | ' + (view?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 120);
    })})`));
    await waitFor(4000, async () => (await openStreams()) >= 1);
    await page.waitForTimeout(1500);
    const most2 = await watch.stop();
    check(most2 === 1, `never more than one connection while switching (most at once: ${most2})`);
    const beforeBack = await page.evaluate(() => ({
        fs: !!document.fullscreenElement, filled: !!document.querySelector('.tv-shell-fill'),
        mode: document.querySelector('.tv-shell-playback')?.getAttribute('data-mode') ?? null, url: location.pathname.slice(-20),
    }));
    await backTwice(page);
    const closed = await waitFor(4000, async () => (await openStreams()) === 0);
    check(closed, 'Back closes it: no connection left' + (closed ? '' : ` (before Back: ${JSON.stringify(beforeBack)}; now ${await openStreams()} open, ${JSON.stringify(await shown(page))})`));
    await context.close();
}

console.log('\n8. PC / browser (no TV bridge): unchanged');
{
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();
    const source = await addSource(page);
    await open(page, `${source}/vod/1201/120103`);
    await page.waitForTimeout(1200);
    await focus(page, PLAY_BUTTON);
    await page.keyboard.press('Enter');
    const w = await waitFor(6000, async () => { const s = await web(page); return s.engine && s.src ? s : null; });
    check(!!w, 'the movie plays in the web player as before');
    await open(page, '/workspace/settings/playback');
    check(!(await page.locator('[data-test-id="select-tv-player"]').count()), 'there is no TV player choice');
    await context.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
