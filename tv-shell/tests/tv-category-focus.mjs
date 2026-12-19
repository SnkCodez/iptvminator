#!/usr/bin/env node
/**
 * Remote control, from a category list to its items (Right), at 1280×720 and 960×540:
 *
 *   a category chosen with OK, then Right     the first item of the list (top-left), never the
 *                                             one level with the category on screen
 *   Left back to the categories               the chosen category (unchanged)
 *   Right again, same category                the item focused last in that list
 *   another category chosen, then Right       its first item again
 *
 * In Xtream Live TV, Movies and Series, an M3U playlist's groups and Favorites (its filter by
 * type). Stalker uses the same category list as Xtream (category-view); the mock provider has
 * no Stalker portal.
 *
 * Usage: node tests/tv-category-focus.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
// Xtream and Stalker categories, M3U groups, Favorites folders.
const CATEGORY = 'button.nav-item.category-item, button.nav-item.group-nav-item, button.folder-row';

let failures = 0;
const skipped = [];
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}

async function open(page, path) {
    await page.goto(URL_ + path, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!window.__tvShell && !!document.querySelector('.app-rail a[href]'));
    await page.waitForTimeout(1500);
}

async function addXtream(page) {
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

async function addM3u(page) {
    await open(page, '/workspace/sources');
    await page.getByRole('button', { name: 'Add M3U', exact: true }).click();
    await page.locator('mat-dialog-container input').first().fill(`${PROVIDER}/sample.m3u`);
    await page.locator('mat-dialog-container').getByRole('button', { name: /Add playlist/i }).click();
    await page.locator('button.channel-content').first().waitFor({ timeout: 10000 });
    return new URL(page.url()).pathname.replace(/\/[^/]+$/, '');
}

const key = async (page, name, wait = 450) => {
    await page.keyboard.press(name);
    await page.waitForTimeout(wait);
};

/** The focused element, the chosen category, and the list's first item (top-left, on screen). */
function look(page) {
    return page.evaluate((CATEGORY) => {
        const text = (e) => (e ? (e.innerText || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60) : '');
        const a = document.activeElement;
        const shown = (e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight;
        };
        const items = [...document.querySelectorAll('button.channel-content, mat-card')]
            .filter((e) => shown(e) && !e.closest('.app-rail'))
            .sort((x, y) => {
                const p = x.getBoundingClientRect(), q = y.getBoundingClientRect();
                return Math.abs(p.top - q.top) > 4 ? p.top - q.top : p.left - q.left;
            });
        const selected = document.querySelector('.category-item--selected, button.group-nav-item.selected, button.folder-row[aria-pressed="true"]');
        return {
            focus: text(a),
            onCategory: !!a && !!a.matches && a.matches(CATEGORY),
            onItem: !!a && items.includes(a),
            first: text(items[0]),
            selected: text(selected),
        };
    }, CATEGORY);
}

/** Focus the nth entry of the category list and choose it with OK. */
async function choose(page, index) {
    await page.evaluate(({ CATEGORY, index }) => document.querySelectorAll(CATEGORY)[index]?.focus(), { CATEGORY, index });
    await page.waitForTimeout(300);
    await key(page, 'Enter', 1500);
}

/** The four steps of the contract on the open page; `deep` and `other` are category indexes. */
async function walk(page, name, deep, other) {
    console.log(name);
    // 960×540 Live TV: the category panel is hidden by that layout (1 px wide, an older issue
    // noted apart), so there is no category list to leave. Reported as skipped, not passed.
    const hidden = await page.evaluate((CATEGORY) => {
        const first = document.querySelector(CATEGORY);
        return !!first && first.getBoundingClientRect().width < 40;
    }, CATEGORY);
    if (hidden) {
        skipped.push(name);
        console.log('  - skipped: the category panel is hidden at this size');
        return;
    }
    const categories = await page.evaluate((CATEGORY) => document.querySelectorAll(CATEGORY).length, CATEGORY);
    check(categories > Math.max(deep, other), `the category list is there (${categories} entries)`);
    await choose(page, deep);
    let s = await look(page);
    const chosen = s.selected;
    check(s.onCategory && s.focus === chosen, `OK chose a category low on the screen ("${chosen}")`);
    await key(page, 'ArrowRight');
    s = await look(page);
    check(s.onItem && s.focus === s.first, `Right: the list's first item ("${s.focus}", first "${s.first}")`);
    await key(page, 'ArrowDown');
    await key(page, 'ArrowDown');
    const last = (await look(page)).focus;
    await key(page, 'ArrowLeft');
    s = await look(page);
    check(s.onCategory && s.focus === chosen, `Left: back on the chosen category ("${s.focus}")`);
    await key(page, 'ArrowRight');
    s = await look(page);
    check(s.onItem && s.focus === last, `Right again, same category: the item focused last ("${s.focus}", last "${last}")`);
    await key(page, 'ArrowLeft');
    await choose(page, other);
    const second = (await look(page)).selected;
    await key(page, 'ArrowRight');
    s = await look(page);
    check(second !== chosen && s.onItem && s.focus === s.first,
        `another category ("${second}"), Right: its first item ("${s.focus}", first "${s.first}")`);
}

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    await context.addInitScript(() => {
        window.TvShell = { postMessage: () => {} };
        window.iptvnatorAndroidPlaybackEnabled = false;
    });
    const page = await context.newPage();
    const source = await addXtream(page);
    const low = height >= 720 ? 11 : 8;
    for (const [section, name] of [['live', 'Xtream Live TV'], ['vod', 'Xtream Movies'], ['series', 'Xtream Series']]) {
        await open(page, `${source}/${section}`);
        await walk(page, name, low, low + 2);
    }

    // Favorites: its folders are the list beside the channels (All, Unfiled, and one made here).
    await open(page, `${source}/live`);
    await page.evaluate(() => [...document.querySelectorAll('button.category-item')]
        .find((e) => e.innerText.includes('Live Group 01'))?.click());
    await page.waitForTimeout(1200);
    await page.evaluate(() => {
        for (const row of [...document.querySelectorAll('button.channel-content')].slice(0, 6)) {
            let box = row;
            while (box && !box.querySelector('button[aria-label="Favorite"]')) box = box.parentElement;
            box?.querySelector('button[aria-label="Favorite"]')?.click();
        }
    });
    await page.waitForTimeout(800);
    await open(page, '/workspace/global-favorites');
    await page.locator('[data-test-id="favorite-first-folder"]').click();
    await page.locator('mat-dialog-container input').fill('Example folder');
    await page.locator('mat-dialog-container button[mat-flat-button], mat-dialog-container button.mat-mdc-unelevated-button').last().click();
    await page.waitForTimeout(1200);
    const folders = await page.evaluate((CATEGORY) => document.querySelectorAll(CATEGORY).length, CATEGORY);
    if (folders >= 2) await walk(page, 'Favorites (folders)', 1, 0);
    else check(false, `Favorites shows its folders (${folders} entries)`);
    await context.close();

    // An M3U playlist's groups (a new app, as the Add M3U button shows with no source yet).
    const m3uContext = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    await m3uContext.addInitScript(() => {
        window.TvShell = { postMessage: () => {} };
        window.iptvnatorAndroidPlaybackEnabled = false;
    });
    const list = await m3uContext.newPage();
    const m3u = await addM3u(list);
    await open(list, `${m3u}/groups`);
    await walk(list, 'M3U groups', 3, 1);
    await m3uContext.close();
}
await browser.close();
if (skipped.length) console.log(`\nskipped (category panel hidden): ${skipped.join(', ')}`);
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
