/**
 * Subtitles on the Android TV app (TV layout, bridge simulated), at 1280×720 and 960×540:
 *
 *   the gear's Subtitles group      no "Load subtitle file…" (the TV box has no file picker), and
 *                                   "This video has no subtitles" when it has none
 *   background and position         saved with the size and colour, applied to the web player's
 *                                   subtitles (::cue box, raised cue container)
 *   Media3                          gets the same look and the preferred language with a stream
 *   Settings → Playback             edits the same language and look
 *
 * Uses the mock provider's large catalog (`many`/`pass`); its test clip has no subtitles.
 *
 *   node tests/tv-subtitles.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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

async function playMovie(page, source) {
    await open(page, `${source}/vod/1201/120103`);
    await page.waitForTimeout(1200);
    await page.evaluate((sel) => document.querySelector(sel)?.focus(), PLAY_BUTTON);
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
}

async function openGear(page) {
    await page.evaluate(() => {
        const view = document.querySelector('app-web-player-view');
        view?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }));
        view?.querySelector('.player-controls__tune')?.click();
    });
    await page.locator('[data-test-id="player-settings-subtitles"]').waitFor({ timeout: 4000 }).catch(() => {});
}

const subtitleCss = (page) => page.evaluate(() =>
    [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').filter((t) => t.includes('iptv-subtitle-style')).join('\n'));

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    // The TV app's bridge with Media3 off: the web player plays (as when HTML is chosen).
    await context.addInitScript(() => {
        window.__shellMessages = [];
        window.TvShell = { postMessage: (message) => window.__shellMessages.push(JSON.parse(message)) };
        window.iptvnatorAndroidPlaybackEnabled = window.localStorage.getItem('__testMedia3') === 'on';
    });
    const page = await context.newPage();
    const source = await addSource(page);

    console.log('1. the gear\'s Subtitles group on the TV');
    await playMovie(page, source);
    await waitFor(8000, () => page.evaluate(() => !!document.querySelector('app-web-player-view video')));
    await page.waitForTimeout(2000);
    await openGear(page);
    const group = await page.evaluate(() => {
        const section = document.querySelector('[data-test-id="player-settings-subtitles"]');
        return {
            shown: !!section,
            load: !!section?.querySelector('[data-test-id="player-controls-load-subtitle"]'),
            none: section?.querySelector('[data-test-id="player-controls-no-subtitles"]')?.textContent?.trim() ?? '',
            background: !!document.querySelector('[data-test-id="player-controls-subtitle-background"]'),
            position: !!document.querySelector('[data-test-id="player-controls-subtitle-position"]'),
        };
    });
    check(group.shown && !group.load, 'no "Load subtitle file…" on the TV');
    check(/no subtitles/i.test(group.none), `it says the video has none ("${group.none}")`);
    check(group.background && group.position, 'background and position can be chosen');

    console.log('2. background and position: saved and applied to the web player\'s subtitles');
    await page.locator('[data-test-id="player-controls-subtitle-background"] [data-value="none"]').click();
    await page.locator('[data-test-id="player-controls-subtitle-position"] [data-value="raised"]').click();
    await page.waitForTimeout(300);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('subtitleStyle') ?? '{}'));
    check(stored.background === 'none' && stored.position === 'raised', `saved (${JSON.stringify(stored)})`);
    const css = await subtitleCss(page);
    check(/::cue[^}]*background-color: transparent/.test(css), 'no box: the cue background is transparent, with an outline');
    check(/::-webkit-media-text-track-container[^}]*translateY/.test(css), 'raised: the cue container moves up');

    console.log('3. Media3 gets the same look and the preferred language');
    await page.evaluate(() => {
        localStorage.setItem('subtitleLanguage', 'es');
        localStorage.setItem('__testMedia3', 'on');
    });
    await playMovie(page, source);
    const native = await waitFor(5000, () => page.evaluate(() =>
        window.__shellMessages.find(([name]) => name === 'playNative')));
    const subtitles = native?.[2]?.subtitles ?? {};
    check(subtitles.background === 'none' && subtitles.position === 'raised', `the look travels with the stream (${JSON.stringify(subtitles)})`);
    check(subtitles.language === 'es', 'and the preferred language');

    console.log('4. Settings → Playback: the same language and look');
    await open(page, '/workspace/settings/playback');
    const pick = async (select, option) => {
        await page.locator(`[data-test-id="${select}"]`).click();
        await page.locator(`mat-option[data-test-id="${option}"]`).click();
        await page.waitForTimeout(300);
    };
    await pick('select-subtitle-language', 'pt');
    await pick('select-subtitle-position', 'bottom');
    await pick('select-subtitle-background', 'solid');
    const saved = await page.evaluate(() => ({
        language: localStorage.getItem('subtitleLanguage'),
        style: JSON.parse(localStorage.getItem('subtitleStyle') ?? '{}'),
    }));
    check(saved.language === 'pt', `the language is saved for the players ("${saved.language}")`);
    check(saved.style.position === 'bottom' && saved.style.background === 'solid',
        `the look is saved for the players (${JSON.stringify(saved.style)})`);
    await context.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
