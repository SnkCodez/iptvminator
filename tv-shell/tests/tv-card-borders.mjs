#!/usr/bin/env node
/**
 * Channel cards in Live TV › All items (the logo grid), at 1280×720 and 960×540:
 *
 *   Dark and the five step B presets     the card draws no border (transparent, as in Dark);
 *                                        the theme's separator lines keep their colour
 *   Home, the same themes                default and modern layouts draw a soft outline
 *                                        (above 0 and at most 10% opaque; Dark's is 5%);
 *                                        pixel layouts (Pocket, Dungeon) draw their thick
 *                                        2px opaque border
 *
 * Usage: node tests/tv-card-borders.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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

// Theme id, body data-app-theme, and the separator colour the theme keeps.
const THEMES = [
    ['DARK_THEME', 'dark', null],
    ['POCKET_THEME', 'pocket', 'rgb(27, 22, 51)'],
    ['NEON_THEME', 'neon', 'rgb(43, 43, 69)'],
    ['DUNGEON_THEME', 'dungeon', 'rgb(10, 11, 14)'],
    ['BLAUGRANA_THEME', 'blaugrana', 'rgb(68, 124, 179)'],
    ['PURPLE_GOLD_THEME', 'purple-gold', 'rgb(133, 98, 167)'],
];

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}

let maxLive = 0;
async function streams() {
    const r = await fetch(`${PROVIDER}/__open-streams`).then((x) => x.json());
    maxLive = Math.max(maxLive, r.live);
}

async function open(page, path) {
    await page.goto(URL_ + path, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!window.__tvShell && !!document.querySelector('.app-rail a[href]'));
    await page.waitForTimeout(1200);
}

async function addXtream(page) {
    await open(page, '/workspace/sources');
    await page.getByRole('button', { name: 'Add Xtream', exact: true }).click();
    const dialog = page.locator('mat-dialog-container');
    await dialog.waitFor();
    for (const [name, value] of [['title', 'Synthetic portal'], ['serverUrl', PROVIDER], ['username', 'user'], ['password', 'pass']]) {
        await dialog.locator(`input[formcontrolname="${name}"]`).fill(value);
    }
    await dialog.getByRole('button', { name: 'Add playlist', exact: true }).click();
    await page.waitForURL(/\/workspace\/xtreams\/[^/]+\//, { timeout: 20000 });
    return new URL(page.url()).pathname.replace(/\/[^/]+$/, '');
}

async function setTheme(page, theme) {
    await open(page, '/workspace/settings/appearance');
    const option = page.locator(`[data-test-id="select-theme"] [data-test-id="${theme}"]`);
    await option.waitFor({ state: 'visible', timeout: 15000 });
    const already = (await option.getAttribute('aria-checked')) === 'true';
    await option.click();
    if (!already) {
        // Settings save themselves: let the (zoneless) page paint once, then
        // wait until the theme is written.
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r))));
        await page.waitForFunction(
            () =>
                document
                    .querySelector('form[data-settings-saved]')
                    ?.getAttribute('data-settings-saved') === 'true',
            undefined,
            { timeout: 10000 }
        );
    }
}

async function openAllItems(page, source) {
    await open(page, source + '/live');
    const cards = page.locator('.live-all-items-grid mat-card').locator('visible=true');
    if ((await cards.count()) === 0) {
        await page.getByText('All items', { exact: true }).locator('visible=true').first().click();
    }
    await cards.first().waitFor({ timeout: 20000 });
    await page.waitForTimeout(500);
}

/** The first card's border and the theme's separator, as drawn. */
function look(page) {
    return page.evaluate(() => {
        const card = [...document.querySelectorAll('.live-all-items-grid mat-card')].find(
            (el) => el.getBoundingClientRect().width > 0
        );
        const cs = getComputedStyle(card);
        // A probe that draws the separator token as a border colour.
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;border:1px solid var(--app-separator)';
        card.parentElement.appendChild(probe);
        const separator = getComputedStyle(probe).borderTopColor;
        probe.remove();
        return {
            theme: document.body.dataset.appTheme ?? '',
            border: cs.borderTopColor,
            separator,
        };
    });
}

const transparent = (color) => color === 'rgba(0, 0, 0, 0)' || color === 'transparent';

/** The Home source tile's outline, width and active layout profile. */
async function homeOutline(page) {
    await open(page, '/workspace/dashboard');
    const tile = page.locator('.rail__art').locator('visible=true').first();
    await tile.waitFor({ timeout: 20000 });
    return page.evaluate(() => {
        const tile = [...document.querySelectorAll('.rail__art')].find((el) => el.getBoundingClientRect().width > 0);
        const cs = getComputedStyle(tile);
        const color = cs.borderTopColor;
        // Resolve any colour syntax (rgba, color(srgb ...)) through a canvas pixel.
        const c = document.createElement('canvas').getContext('2d');
        c.fillStyle = color;
        c.fillRect(0, 0, 1, 1);
        return {
            layout: document.body.dataset.appLayout ?? '',
            width: cs.borderTopWidth,
            color,
            alpha: c.getImageData(0, 0, 1, 1).data[3] / 255,
        };
    });
}

const browser = await chromium.launch();
try {
    for (const [width, height] of [
        [1280, 720],
        [960, 540],
    ]) {
        console.log(`\n######## ${width}×${height}`);
        const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
        await context.addInitScript(() => {
            window.TvShell = { postMessage: () => {} };
            window.iptvnatorAndroidPlaybackEnabled = false;
        });
        const page = await context.newPage();
        const source = await addXtream(page);
        await streams();
        for (const [id, name, separator] of THEMES) {
            await setTheme(page, id);
            await openAllItems(page, source);
            await streams();
            const s = await look(page);
            check(s.theme === name, `${name}: the theme is applied (${s.theme})`);
            check(transparent(s.border), `${name}: the channel card draws no border (${s.border})`);
            if (separator) {
                check(s.separator === separator, `${name}: the separator keeps its colour (${s.separator})`);
            }
            const home = await homeOutline(page);
            const expectsPixel = name === 'pocket' || name === 'dungeon';
            if (expectsPixel) {
                check(
                    home.layout === 'pixel' &&
                        home.width === '2px' &&
                        home.alpha === 1,
                    `${name}: the Home tile draws the thick opaque pixel border (${home.width} ${home.color}, layout "${home.layout}")`
                );
            } else {
                check(
                    home.layout !== 'pixel' &&
                        home.alpha > 0 &&
                        home.alpha <= 0.1,
                    `${name}: the Home tile outline is soft but drawn (${home.color}, ${home.alpha.toFixed(2)} opaque, layout "${home.layout}")`
                );
            }
        }
        await context.close();
    }
} finally {
    await browser.close();
}
await streams();
check(maxLive <= 1, `never more than one provider connection at once (max ${maxLive})`);
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
