/**
 * Media3's channel card (banner L2) in every theme, at 1280×720 and 960×540 (bridge simulated):
 *
 *   each of the 13 themes      the live page's `nativeChannelInfo` carries the card: number,
 *                              name, initials, a logo that is http(s) or '' and the theme's
 *                              colours as #RRGGBB (never null in a current browser)
 *   contrast                   the programme bar on its rail, and each text on what it sits on,
 *                              at least 3:1 (SPEC-temas §3.9): name, programme and number on the
 *                              surface; the initials on the accent circle
 *   System                     with the TV in light and in dark
 *   the provider               never more than one connection at once
 *
 * The colours are the ones the page sends (tv-shell-channel-card.ts), exactly what Media3 paints.
 * Uses the mock provider's large catalog (`many`/`pass`).
 *
 *   node tests/tv-channel-card-theme-contrast.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
// [what, colour, the colour under it]
const PAIRS = [
    ['the bar on its rail', 'progress', 'progressRail'],
    ['the name on the surface', 'text', 'surface'],
    ['the programme on the surface', 'textSecondary', 'surface'],
    ['the number on the surface', 'accentText', 'surface'],
    ['the initials on the accent', 'onAccent', 'accent'],
];
const KEYS = ['accent', 'onAccent', 'accentText', 'surface', 'text', 'textSecondary', 'progress', 'progressRail'];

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

/** WCAG relative luminance of #RRGGBB. */
function luminance(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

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

async function open(page, path) {
    await page.goto(URL_ + path, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!window.__tvShell && !!document.querySelector('.app-rail a[href]'));
    await page.waitForTimeout(1200);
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

async function setTheme(page, theme) {
    await open(page, '/workspace/settings/appearance');
    const option = page.locator(`[data-test-id="select-theme"] [data-test-id="${theme}"]`);
    await option.waitFor({ state: 'visible', timeout: 15000 });
    const already = (await option.getAttribute('aria-checked')) === 'true';
    await option.click();
    if (!already) {
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r))));
        await page.waitForFunction(
            () => document.querySelector('form[data-settings-saved]')?.getAttribute('data-settings-saved') === 'true',
            undefined,
            { timeout: 10000 }
        );
    }
}

/** Opens channel 03 in (simulated) Media3 and returns the card the page sent for it. */
async function liveCard(page, source) {
    await open(page, `${source}/live`);
    await page.evaluate(() => { window.__shellMessages.length = 0; });
    await page.evaluate(() => [...document.querySelectorAll('mat-card')]
        .find((e) => /Live Group 01 Channel 03/.test(e.innerText))?.focus());
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
    const play = await waitFor(4000, async () => (await sent(page, 'playNative'))[0]);
    const card = await waitFor(4000, async () =>
        (await sent(page, 'nativeChannelInfo')).map(([, info]) => info).find((info) => /Channel 03/.test(info?.title ?? '')));
    const look = await page.evaluate(() => ({
        theme: document.body.dataset.appTheme ?? '',
        dark: document.body.classList.contains('dark-theme'),
    }));
    // Media3 closes: the page is back on the list for the next theme.
    if (play) {
        await page.evaluate((id) => window.dispatchEvent(new CustomEvent('iptvnator:android-playback-result', {
            detail: { id, result: { started: true, playedMs: 2000, positionMs: 0, durationMs: 0 } },
        })), play[1]);
    }
    await page.waitForTimeout(400);
    return { card, look };
}

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    await context.addInitScript(tvBridge);
    const page = await context.newPage();
    const source = await addSource(page);
    await streams();
    for (const [theme, scheme] of THEMES) {
        await page.emulateMedia({ colorScheme: scheme });
        await setTheme(page, theme);
        const { card, look } = await liveCard(page, source);
        await streams();
        const label = `${theme} (${scheme}, ${look.theme || 'no preset'}${look.dark ? ', dark' : ''})`;
        console.log(label);
        check(!!card, 'the page sends the card');
        if (!card) continue;
        check(Number.isInteger(card.number) && card.number > 0 && /Channel 03/.test(card.name),
            `number and name (${card.number}, "${card.name}")`);
        check(/^[\p{L}\p{N}]{1,2}$/u.test(card.initials), `initials ("${card.initials}")`);
        check(card.logo === '' || /^https?:\/\//.test(card.logo), 'the logo is http(s) or none');
        const colours = card.colours;
        check(!!colours && KEYS.every((k) => /^#[0-9A-F]{6}$/.test(colours[k] ?? '')),
            `the theme's colours as #RRGGBB (${colours ? KEYS.map((k) => colours[k]).join(' ') : 'null'})`);
        if (!colours) continue;
        for (const [what, top, under] of PAIRS) {
            const ratio = contrast(colours[top], colours[under]);
            check(ratio >= 3, `${what}: ${ratio.toFixed(2)}:1 (${colours[top]} on ${colours[under]})`);
        }
    }
    await context.close();
}
await browser.close();
await streams();
check(most <= 1, `never more than one provider connection at once (max ${most})`);
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
