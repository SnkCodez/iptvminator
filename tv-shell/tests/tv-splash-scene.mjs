#!/usr/bin/env node
/**
 * Start screen Day / Night choice (theme step C) on the TV, with the remote,
 * at 1280×720 and 960×540:
 *
 *   first start, nothing saved         the night scene, and the day one is not
 *                                      even downloaded
 *   Settings › Appearance: one Down    the «Start screen» row, in the Theme
 *   from the row just above it (the    card, with the focus and on screen;
 *   accent row on Dark, the theme      Night chosen. Each move starts from a
 *   picker on Blaugrana), one Up       named row, so it does not depend on how
 *   from the cover size                many rows Appearance has
 *   OK, Up to Day, OK                  saved by itself and copied for the next
 *                                      start (localStorage)
 *   restart, bundle held               <html data-splash="day"> before the
 *                                      first frame: every frame of the start
 *                                      screen shows the day scene and the night
 *                                      one is never requested; Settings then
 *                                      shows Day and the copy stays
 *   back to Night, restart             the night scene again, day never asked
 *
 * Uses no provider: nothing here opens a playlist.
 *
 * Usage: node tests/tv-splash-scene.mjs [--url http://127.0.0.1:43330]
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
const COPY_KEY = 'iptvminator.splashScene';
const SELECT = '[data-test-id="select-splash-scene"]';

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}

const key = async (page, name, wait = 350) => {
    await page.keyboard.press(name);
    await page.waitForTimeout(wait);
};

/**
 * Starts the app with the bundle held, recording the start screen's
 * background on every frame from the first one, and which scenes were asked
 * for. Returns what the start screen showed, then lets the app load.
 */
async function coldStart(context) {
    let release;
    const held = new Promise((resolve) => (release = resolve));
    const handler = async (route) => {
        await held;
        await route.continue();
    };
    await context.route(/\/main(-[^/]*)?\.js$/, handler);
    const page = await context.newPage();
    const asked = [];
    page.on('request', (req) => {
        const m = /splash-(day|night)\.svg/.exec(req.url());
        if (m) asked.push(m[1]);
    });
    await page.addInitScript(() => {
        const frames = [];
        window.__splashFrames = frames;
        const tick = () => {
            const splash = document.getElementById('initial-splash');
            if (splash) frames.push(getComputedStyle(splash).backgroundImage);
            if (frames.length < 40) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    });
    await page.goto(URL_ + '/', { waitUntil: 'commit' });
    await page.waitForSelector('#initial-splash');
    await page.waitForFunction(() => window.__splashFrames.length >= 10);
    const seen = await page.evaluate(() => ({
        frames: window.__splashFrames.slice(),
        mark: document.documentElement.dataset.splash ?? '',
    }));
    release();
    await page.waitForFunction(
        () => !document.getElementById('initial-splash'),
        null,
        { timeout: 30000 }
    );
    await context.unroute(/\/main(-[^/]*)?\.js$/, handler);
    return { page, asked, ...seen };
}

function scenes(frames) {
    return [
        ...new Set(
            frames.map((b) =>
                b.includes('splash-day.svg')
                    ? 'day'
                    : b.includes('splash-night.svg')
                      ? 'night'
                      : 'other'
            )
        ),
    ];
}

function checkStart(start, want, label) {
    const other = want === 'day' ? 'night' : 'day';
    const shown = scenes(start.frames);
    check(
        shown.length === 1 && shown[0] === want,
        `${label}: every frame of the start screen shows the ${want} scene ` +
            `(${start.frames.length} frames: ${shown.join(', ')})`
    );
    check(
        start.asked.includes(want) && !start.asked.includes(other),
        `${label}: only the ${want} scene is downloaded (${start.asked.join(', ') || 'none'})`
    );
    check(
        start.mark === (want === 'day' ? 'day' : ''),
        `${label}: <html data-splash="${start.mark}">`
    );
}

/** What the remote is on. */
function focus(page) {
    return page.evaluate((selector) => {
        const a = document.activeElement;
        const r = a?.getBoundingClientRect();
        const row = document.querySelector('[data-setting-id="splash-scene"]');
        const themeCard = document
            .querySelector('[data-setting-id="theme"]')
            ?.closest('.settings-card');
        return {
            onSelect: !!a && !!a.closest(selector),
            onScreen:
                !!r &&
                r.width > 0 &&
                r.top >= 0 &&
                r.left >= 0 &&
                r.bottom <= innerHeight &&
                r.right <= innerWidth,
            nextToTheme: !!row && !!themeCard && themeCard.contains(row),
            value:
                document
                    .querySelector(`${selector} .mat-mdc-select-value`)
                    ?.textContent?.trim() ?? '',
        };
    }, SELECT);
}

async function openAppearance(page) {
    await page.goto(URL_ + '/workspace/settings/appearance', {
        waitUntil: 'networkidle',
    });
    await page.waitForFunction(
        () =>
            !!window.__tvShell &&
            !!document.querySelector('[data-test-id="select-theme"]')
    );
    await page.waitForTimeout(1200);
}

async function chooseTheme(page, theme) {
    await page
        .locator(`[data-test-id="select-theme"] [data-test-id="${theme}"]`)
        .click();
    await page.waitForTimeout(800);
}

/** One press of `dir` from `from`: is the remote then on the Day/Night row? */
async function stepTo(page, from, dir) {
    await page.locator(from).first().focus();
    await page.waitForTimeout(300);
    await key(page, dir);
    return (await focus(page)).onSelect;
}

/**
 * The row next to it reaches the Day/Night row with one press, whichever
 * row is above: the accent row (Dark) or, on a theme without accents
 * (Blaugrana), the theme picker. Up from the cover size comes back. Leaves
 * the remote on the Day/Night row, on Dark.
 */
async function reachSelect(page) {
    await chooseTheme(page, 'BLAUGRANA_THEME');
    const fromPicker = await stepTo(
        page,
        '[data-test-id="select-theme"] [data-test-id="SYSTEM_THEME"]',
        'ArrowDown'
    );
    await chooseTheme(page, 'DARK_THEME');
    const fromAccent = await stepTo(
        page,
        '[data-test-id^="theme-accent-"]',
        'ArrowDown'
    );
    const fromCovers = await stepTo(
        page,
        '[data-test-id="cover-size-medium"]',
        'ArrowUp'
    );
    return { fromPicker, fromAccent, fromCovers };
}

/** OK on the row, arrows to `scene` (Day is listed first), OK. */
async function pick(page, scene) {
    await key(page, 'Enter', 600);
    for (let i = 0; i < 3; i += 1) {
        const active = await page.evaluate(
            () =>
                document
                    .querySelector('mat-option.mat-mdc-option-active')
                    ?.getAttribute('data-test-id') ?? ''
        );
        if (active === `splash-scene-${scene}`) break;
        await key(page, scene === 'day' ? 'ArrowUp' : 'ArrowDown');
    }
    await key(page, 'Enter', 1200);
    return page.evaluate((k) => localStorage.getItem(k), COPY_KEY);
}

const browser = await chromium.launch();
for (const [width, height] of [
    [1280, 720],
    [960, 540],
]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({
        viewport: { width, height },
        hasTouch: false,
    });
    await context.addInitScript(() => {
        window.TvShell = { postMessage: () => undefined };
        window.iptvnatorAndroidPlaybackEnabled = false;
    });

    const first = await coldStart(context);
    checkStart(first, 'night', 'first start');

    const page = first.page;
    await openAppearance(page);
    const reached = await reachSelect(page);
    const at = await focus(page);
    check(
        reached.fromPicker,
        'Blaugrana (no accent row): Down from the theme picker reaches «Start screen»'
    );
    check(
        reached.fromAccent,
        'Dark: Down from the accent row reaches «Start screen»'
    );
    check(
        reached.fromCovers && at.onScreen,
        'Up from the cover size comes back to «Start screen», on screen'
    );
    check(at.nextToTheme, '«Start screen» is in the Theme card');
    check(/night|noche/i.test(at.value), `Night by default ("${at.value}")`);

    const copy = await pick(page, 'day');
    check(copy === 'day', `Day chosen: copied for the next start (${copy})`);
    check(
        /day|día/i.test((await focus(page)).value),
        `the row shows Day ("${(await focus(page)).value}")`
    );
    await page.close();

    const second = await coldStart(context);
    checkStart(second, 'day', 'restart with Day');

    // Day was saved, not only copied: Settings shows it after the restart,
    // and opening Appearance keeps the copy.
    await openAppearance(second.page);
    const saved = await focus(second.page);
    const kept = await second.page.evaluate(
        (k) => localStorage.getItem(k),
        COPY_KEY
    );
    check(
        /day|día/i.test(saved.value) && kept === 'day',
        `after the restart Settings shows Day ("${saved.value}"), copy ${kept}`
    );
    await reachSelect(second.page);
    const back = await pick(second.page, 'night');
    check(back === 'night', `Night chosen again: copied (${back})`);
    await second.page.close();

    const third = await coldStart(context);
    checkStart(third, 'night', 'restart with Night');
    await third.page.close();
    await context.close();
}
await browser.close();
process.exit(failures ? 1 : 0);
