/**
 * The sync scene (docs/architecture/workspace-shell.md#sync-scene) on the TV, at 1280×720 and
 * 960×540, with the mock provider:
 *
 *   the scene          a sync covers the whole screen with the start screen's scene, Night or
 *                      Day as chosen in Settings › Appearance, and nothing of the app shows
 *   each phase         every provider request the sync makes is held until its line is checked:
 *                      categories, live channels, movies and series each have their own line,
 *                      in English and in Spanish
 *   the bar            a pixel bar with a fill on a rail, indeterminate while the total is unknown
 *   contrast           title, badge, phase, detail and progress at least 3:1 on the box, and the
 *                      fill at least 3:1 on its rail, in each of the 13 themes (System in light
 *                      and dark)
 *   the provider       never more than one connection at once
 *
 * The phases a TV never has (saving, restoring, reading a saved catalog: SQLite only) are covered
 * by the unit tests of workspace-shell.facade.spec.ts.
 *
 *   node tests/tv-sync-scene.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331] [--shots <dir>]
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const args = process.argv.slice(2);
const opt = (name, def) => {
    const i = args.indexOf(name);
    return i === -1 ? def : args[i + 1];
};
const URL_ = opt('--url', 'http://127.0.0.1:43330');
const PROVIDER = opt('--provider', 'http://127.0.0.1:43331');
const SHOTS = opt('--shots', '');

// [theme id, the TV's colour scheme]
const THEMES = [
    ['DARK_THEME', 'dark'],
    ['LIGHT_THEME', 'light'],
    ['SYSTEM_THEME', 'light'],
    ['SYSTEM_THEME', 'dark'],
    ['CREAM_THEME', 'light'],
    ['MOCHA_THEME', 'dark'],
    ['NIGHT_OWL_THEME', 'dark'],
    ['BLACK_OLED_THEME', 'dark'],
    ['HIGH_CONTRAST_THEME', 'dark'],
    ['POCKET_THEME', 'light'],
    ['NEON_THEME', 'dark'],
    ['DUNGEON_THEME', 'dark'],
    ['BLAUGRANA_THEME', 'dark'],
    ['PURPLE_GOLD_THEME', 'dark'],
];
// The provider request each phase waits on, and its line.
const PHASES = {
    get_live_categories: 'categories',
    get_vod_categories: 'categories',
    get_series_categories: 'categories',
    get_live_streams: 'live',
    get_vod_streams: 'movies',
    get_series: 'series',
};
const LINES = {
    en: {
        categories: 'Asking the provider for the categories…',
        live: 'Downloading the live channels…',
        movies: 'Downloading the movies…',
        series: 'Downloading the series…',
    },
    es: {
        categories: 'Pidiendo las categorías al proveedor…',
        live: 'Bajando los canales en vivo…',
        movies: 'Bajando las películas…',
        series: 'Bajando las series…',
    },
};

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let most = 0;
const streams = async () => {
    const r = await (await fetch(`${PROVIDER}/__open-streams`)).json();
    most = Math.max(most, r.live);
};

function tvBridge() {
    window.TvShell = { postMessage: () => {} };
    window.iptvnatorAndroidPlaybackEnabled = true;
}

/**
 * Holds the provider's catalog requests one at a time. `next()` waits for the next held one and
 * returns its action; `release()` lets it go. With `hold = false` every request passes.
 */
function provider(context) {
    const queue = [];
    const waiters = [];
    const gate = { hold: true };
    context.route('**/api/xtream?**', async (route) => {
        const action = new URL(route.request().url()).searchParams.get('action') || '';
        if (!gate.hold || !(action in PHASES)) return route.continue().catch(() => {});
        await new Promise((resolve) => {
            const held = { action, resolve };
            const waiter = waiters.shift();
            if (waiter) waiter(held);
            else queue.push(held);
        });
        return route.continue().catch(() => {});
    });
    let current = null;
    return {
        gate,
        async next(ms = 20000) {
            current = queue.shift() ?? (await Promise.race([
                new Promise((resolve) => waiters.push(resolve)),
                sleep(ms).then(() => null),
            ]));
            return current?.action ?? null;
        },
        release() {
            current?.resolve();
            current = null;
        },
        releaseAll() {
            gate.hold = false;
            this.release();
            while (queue.length) queue.shift().resolve();
        },
    };
}

async function open(page, pathname) {
    await page.goto(URL_ + pathname, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!window.__tvShell && !!document.querySelector('.app-rail a[href]'));
    await page.waitForTimeout(1200);
}

async function addSource(page) {
    await open(page, '/workspace/sources');
    await page.getByRole('button', { name: /^(Add Xtream|Añadir Xtream)$/ }).click();
    const dialog = page.locator('mat-dialog-container');
    await dialog.waitFor();
    for (const [name, value] of [['title', 'Sync portal'], ['serverUrl', PROVIDER], ['username', 'many'], ['password', 'pass']]) {
        await dialog.locator(`input[formcontrolname="${name}"]`).fill(value);
    }
    await dialog.getByRole('button', { name: /^(Add playlist|Añadir lista|Agregar lista de reproducción)$/ }).click();
}

async function saved(page) {
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r))));
    await page.waitForFunction(
        () => document.querySelector('form[data-settings-saved]')?.getAttribute('data-settings-saved') === 'true',
        undefined,
        { timeout: 10000 }
    );
}

async function setTheme(page, theme) {
    await open(page, '/workspace/settings/appearance');
    const option = page.locator(`[data-test-id="select-theme"] [data-test-id="${theme}"]`);
    await option.waitFor({ state: 'visible', timeout: 15000 });
    const already = (await option.getAttribute('aria-checked')) === 'true';
    await option.click();
    if (!already) await saved(page);
}

/** The app's language, as Settings › General saves it (the TV's own language picks it the same way). */
async function setLanguage(page, lang) {
    await open(page, '/workspace/settings/general');
    await page.locator('[data-test-id="select-language"]').click();
    await page.locator(`mat-option[data-test-id="${lang}"]`).click();
    await saved(page);
    await page.waitForTimeout(400);
}

async function setScene(page, scene) {
    await open(page, '/workspace/settings/appearance');
    const select = page.locator('[data-test-id="select-splash-scene"]');
    await select.click();
    const option = page.locator(`mat-option[data-test-id="${scene}"], mat-option[value="${scene}"]`).first();
    if (await option.count()) await option.click();
    else await page.getByRole('option', { name: scene === 'day' ? /^(Day|Día)$/ : /^(Night|Noche)$/ }).click();
    await saved(page).catch(() => {});
    await page.waitForTimeout(400);
}

/** What the scene shows now, and the contrast of each text and of the bar. */
function look(page) {
    return page.evaluate(async () => {
        const overlay = document.querySelector('.dialioplayer-sync');
        if (!overlay) return null;
        // The moving parts of the picture, read from the SVG itself and placed the way the
        // background draws it (full height, centred): the character's walk and hop, and the
        // blinking stars.
        const animated = async (scene) => {
            const svgText = await (await fetch(`assets/splash/splash-${scene}.svg`)).text();
            const svg = new DOMParser().parseFromString(svgText, 'image/svg+xml');
            const style = svg.querySelector('style').textContent;
            const [, walk] = style.match(/@keyframes w[{]from[{]transform:translateX[(](-?[0-9.]+)px/);
            const [, hop] = style.match(/@keyframes h[{]50%[{]transform:translateY[(](-?[0-9.]+)px/);
            const body = svg.querySelector('.h > g');
            const [, tx, ty, k] = body.getAttribute('transform').match(/translate[(]([0-9.-]+) ([0-9.-]+)[)] scale[(]([0-9.]+)[)]/).map(Number);
            const size = 14 * k;
            const [vx, , vw, vh] = svg.documentElement.getAttribute('viewBox').split(' ').map(Number);
            const s = innerHeight / vh;
            const left = (innerWidth - vw * s) / 2;
            const place = (x1, y1, x2, y2) => ({ left: left + (x1 - vx) * s, top: y1 * s, right: left + (x2 - vx) * s, bottom: y2 * s });
            const zones = [{ name: 'character', ...place(tx + Number(walk), ty + Number(hop), tx + size, ty + size) }];
            for (const star of svg.querySelectorAll('rect.b')) {
                const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((a) => Number(star.getAttribute(a)));
                zones.push({ name: 'star', ...place(x, y, x + w, y + h) });
            }
            return zones;
        };
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const rgba = (colour) => {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = '#000';
            ctx.fillStyle = colour;
            ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data];
        };
        const lum = ([r, g, b]) => {
            const [R, G, B] = [r, g, b].map((v) => v / 255)
                .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
            return 0.2126 * R + 0.7152 * G + 0.0722 * B;
        };
        const ratio = (a, b) => {
            const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
            return (hi + 0.05) / (lo + 0.05);
        };
        // A colour as seen: a translucent one over what is under it.
        const over = (top, under) => {
            const a = top[3] / 255;
            return [0, 1, 2].map((i) => Math.round(top[i] * a + under[i] * (1 - a))).concat(255);
        };
        const box = overlay.querySelector('.dialioplayer-sync__box');
        const boxBg = rgba(getComputedStyle(box).backgroundColor);
        const texts = {};
        for (const [name, selector] of [
            ['title', 'h3'],
            ['badge', '.workspace-loading-overlay__badge'],
            ['phase', '.workspace-loading-overlay__phase'],
            ['detail', '.workspace-loading-overlay__detail'],
            ['progress', '.workspace-loading-overlay__progress-copy'],
        ]) {
            const el = box.querySelector(selector);
            if (el) texts[name] = { text: el.textContent.trim(), ratio: ratio(over(rgba(getComputedStyle(el).color), boxBg), boxBg) };
        }
        const bar = box.querySelector('.dialioplayer-sync__bar');
        const fill = bar?.querySelector('i');
        const rail = bar ? over(rgba(getComputedStyle(bar).backgroundColor), boxBg) : null;
        const o = overlay.getBoundingClientRect();
        const b = box.getBoundingClientRect();
        const zones = await animated(overlay.dataset.scene);
        const onScreen = (z) => z.right > 0 && z.left < innerWidth && z.bottom > 0 && z.top < innerHeight;
        const meets = (z) => b.left < z.right && b.right > z.left && b.top < z.bottom && b.bottom > z.top;
        const character = zones[0];
        const corners = [[2, 2], [innerWidth - 3, 2], [2, innerHeight - 3], [innerWidth - 3, innerHeight - 3], [innerWidth / 2, innerHeight / 3]];
        return {
            scene: overlay.dataset.scene,
            picture: getComputedStyle(overlay).backgroundImage,
            covers: o.left <= 0 && o.top <= 0 && o.right >= innerWidth && o.bottom >= innerHeight,
            onTop: corners.every(([x, y]) => overlay.contains(document.elementFromPoint(x, y))),
            boxInside: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight,
            boxOpaque: boxBg[3] === 255 && getComputedStyle(box).opacity === '1' && getComputedStyle(box).visibility === 'visible',
            boxAtCentre: box.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)),
            box: { left: Math.round(b.left), top: Math.round(b.top), right: Math.round(b.right), bottom: Math.round(b.bottom) },
            character: { left: Math.round(character.left), top: Math.round(character.top), right: Math.round(character.right), bottom: Math.round(character.bottom) },
            covered: zones.filter((z) => onScreen(z) && meets(z)).map((z) => `${z.name} ${Math.round(z.left)},${Math.round(z.top)}`),
            zonesOnScreen: zones.filter(onScreen).length,
            phaseSize: parseFloat(getComputedStyle(box.querySelector('.workspace-loading-overlay__phase')).fontSize),
            texts,
            bar: bar && fill ? {
                mode: bar.dataset.mode,
                ratio: ratio(over(rgba(getComputedStyle(fill).backgroundColor), rail), rail),
                fillWidth: fill.getBoundingClientRect().width,
            } : null,
            theme: document.body.dataset.appTheme ?? '',
            viewport: { width: innerWidth, height: innerHeight },
        };
    });
}

/**
 * Waits for the scene's phase line to read `line`, and for the box's entrance and the line's
 * typing to end, so what is measured is what stays on screen.
 */
async function phaseReads(page, line) {
    return page.waitForFunction(
        (line) => {
            const phase = document.querySelector('.dialioplayer-sync .workspace-loading-overlay__phase');
            const box = document.querySelector('.dialioplayer-sync__box');
            return phase?.textContent.trim() === line &&
                box.getAnimations().length === 0 &&
                phase.getAnimations().length === 0;
        },
        line,
        { timeout: 8000 }
    ).then(() => true, () => false);
}

function contrastChecks(label, seen) {
    for (const [name, { ratio, text }] of Object.entries(seen.texts)) {
        if (!text) continue;
        check(ratio >= 3, `${label}: ${name} on the box ${ratio.toFixed(2)}:1`);
    }
    check(!!seen.bar && seen.bar.ratio >= 3, `${label}: the bar on its rail ${seen.bar?.ratio.toFixed(2)}:1`);
}

function sceneChecks(label, seen, scene) {
    check(seen.scene === scene && seen.picture.includes(`splash-${scene}.svg`),
        `${label}: the ${scene} scene (${seen.picture.slice(0, 80)})`);
    check(seen.covers && seen.onTop, `${label}: the scene covers the whole screen, nothing of the app shows`);
    check(seen.boxInside && seen.boxOpaque && seen.boxAtCentre, `${label}: the box is on screen, opaque and on top`);
    areaChecks(label, seen);
}

/**
 * The box leaves the moving parts of the picture in view, keeps the TV's 5% safe margin and
 * a step line of at least 24px at 1280×720 (the same share of the screen at 960×540).
 */
function areaChecks(label, seen) {
    const { box, character } = seen;
    check(seen.zonesOnScreen > 0 && seen.covered.length === 0,
        `${label}: the box ${box.left},${box.top}-${box.right},${box.bottom} leaves the animation in view (character ${character.left},${character.top}-${character.right},${character.bottom}${seen.covered.length ? `; covers ${seen.covered.join(', ')}` : ''})`);
    const [w, h] = [seen.viewport.width, seen.viewport.height];
    check(box.left >= w * 0.05 - 1 && w - box.right >= w * 0.05 - 1 && box.top >= h * 0.05 - 1 && h - box.bottom >= h * 0.05 - 1,
        `${label}: the box keeps the 5% safe margin (${box.left}/${w - box.right} px at the sides, ${h - box.bottom} px below)`);
    check(seen.phaseSize >= (24 * h) / 720 - 0.5, `${label}: the step line is ${seen.phaseSize.toFixed(1)}px (at least ${((24 * h) / 720).toFixed(1)})`);
}

/** One sync, phase by phase: each held request must show its own line. */
async function walkPhases(page, held, lang, label, shot) {
    const seenKinds = new Set();
    let first = true;
    for (;;) {
        const action = await held.next(first ? 20000 : 6000);
        if (!action) break;
        const kind = PHASES[action];
        const ok = await phaseReads(page, LINES[lang][kind]);
        const seen = await look(page);
        check(ok, `${label}: while ${action} waits, the line reads "${LINES[lang][kind]}" (${seen?.texts.phase?.text ?? 'no scene'})`);
        if (seen) {
            if (first) sceneChecks(label, seen, 'night');
            check(seen.bar?.mode === 'indeterminate' && seen.bar.fillWidth > 0,
                `${label}: ${kind}: the bar runs while the total is unknown`);
            check(!!seen.texts.title?.text && !!seen.texts.detail?.text, `${label}: ${kind}: title "${seen.texts.title?.text}", detail "${seen.texts.detail?.text}"`);
            contrastChecks(`${label} ${kind}`, seen);
            if (shot && first) await page.screenshot({ path: shot });
        }
        seenKinds.add(kind);
        first = false;
        await streams();
        held.release();
    }
    check(['categories', 'live', 'movies', 'series'].every((kind) => seenKinds.has(kind)),
        `${label}: the sync showed categories, live, movies and series (${[...seenKinds].join(', ') || 'nothing'})`);
    return seenKinds;
}

async function sceneGone(page) {
    return page.waitForFunction(() => !document.querySelector('.dialioplayer-sync'), undefined, { timeout: 30000 })
        .then(() => true, () => false);
}

/** A fresh load of the source starts a new sync (the TV keeps the catalog in memory only). */
async function resync(page, source) {
    await page.goto(URL_ + source + '/live', { waitUntil: 'domcontentloaded' });
}

const shot = (name) => (SHOTS ? path.join(SHOTS, name) : '');
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    for (const lang of ['en', 'es']) {
        const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
        await context.addInitScript(tvBridge);
        const held = provider(context);
        const page = await context.newPage();
        held.gate.hold = false;
        if (lang === 'es') await setLanguage(page, 'es');
        held.gate.hold = true;
        await addSource(page);
        console.log(`-- ${lang}: the first sync, phase by phase`);
        await walkPhases(page, held, lang, `${lang} first sync`,
            lang === 'en' && width === 1280 ? shot('sync-escena-noche-1280x720.png') : '');
        check(await sceneGone(page), `${lang}: the scene goes when the sync ends`);
        await page.waitForURL(/\/workspace\/xtreams\/[^/]+\//, { timeout: 20000 });
        const source = new URL(page.url()).pathname.replace(/\/[^/]+$/, '');

        if (lang === 'en') {
            console.log('-- the 13 themes');
            for (const [theme, scheme] of THEMES) {
                held.gate.hold = false;
                await page.emulateMedia({ colorScheme: scheme });
                await setTheme(page, theme);
                held.gate.hold = true;
                await resync(page, source);
                const action = await held.next();
                const seen = action && (await phaseReads(page, LINES.en[PHASES[action]])) ? await look(page) : null;
                const label = `${theme} (${scheme}${seen ? ', ' + (seen.theme || 'no preset') : ''})`;
                check(!!seen, `${label}: the scene shows while ${action ?? 'nothing'} waits`);
                if (seen) {
                    sceneChecks(label, seen, 'night');
                    contrastChecks(label, seen);
                }
                held.releaseAll();
                await sceneGone(page);
                await streams();
            }
            await page.emulateMedia({ colorScheme: 'dark' });
            held.gate.hold = false;
            await setTheme(page, 'DARK_THEME');

            console.log('-- Day');
            await setScene(page, 'day');
            held.gate.hold = true;
            await resync(page, source);
            const action = await held.next();
            const seen = action && (await phaseReads(page, LINES.en[PHASES[action]])) ? await look(page) : null;
            check(!!seen, `Day: the scene shows while ${action ?? 'nothing'} waits`);
            if (seen) {
                sceneChecks('Day', seen, 'day');
                contrastChecks('Day', seen);
                if (width === 1280) await page.screenshot({ path: shot('sync-escena-dia-1280x720.png') || undefined });
            }
            held.releaseAll();
            await sceneGone(page);
            await setScene(page, 'night');
        }
        held.releaseAll();
        await context.close();
    }
}
await browser.close();
await streams();
check(most <= 1, `never more than one provider connection at once (max ${most})`);
if (SHOTS) console.log(`\nscreenshots in ${SHOTS}`);
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
