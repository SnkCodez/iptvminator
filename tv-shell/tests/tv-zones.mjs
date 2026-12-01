/**
 * Remote-control zones: the left rail, the top bar (workspace header) and the
 * content. Drives the real PWA (devserver/server.mjs) with remote keys only,
 * at the TV layout widths 1280×720 and 960×540.
 *
 *   Up / Down in the rail      move icon by icon, in order, and stop at the ends
 *   Right from the rail        enters the content (never the top bar)
 *   Left at the content's edge returns to the rail, on the current section's icon
 *   Up / Down in the content   never enter the rail; Up from the top reaches the top bar
 *   Down from the top bar      returns to the content (never the rail)
 *   every stop                 shows the focus ring, on screen
 *
 *   node tests/tv-zones.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331] [--shots dir]
 */
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const args = process.argv.slice(2);
const opt = (name, def) => {
    const i = args.indexOf(name);
    return i === -1 ? def : args[i + 1];
};
const URL_ = opt('--url', 'http://127.0.0.1:43330');
const PROVIDER = opt('--provider', 'http://127.0.0.1:43331');
const SHOTS = opt('--shots', join(dirname(fileURLToPath(import.meta.url)), 'shots', 'zones'));
mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}

/** Zone, label and visibility of the focused element. */
function where(page) {
    return page.evaluate(() => {
        const a = document.activeElement;
        if (!a || a === document.body) return { zone: 'none', label: '(nothing)', visible: false };
        const r = a.getBoundingClientRect();
        return {
            zone: a.closest('.app-rail') ? 'rail'
                : a.closest('.cdk-overlay-pane') ? 'overlay'
                : a.closest('app-workspace-shell-header') ? 'header'
                : 'content',
            label: (a.getAttribute('aria-label') || a.innerText || a.tagName).replace(/\s+/g, ' ').trim().slice(0, 40),
            current: a.getAttribute('aria-current') === 'page' || a.classList.contains('is-active'),
            visible: (a.classList.contains('tv-focus') || !!a.closest('.tv-focus')) &&
                r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth,
        };
    });
}
const say = (w) => `[${w.zone}] "${w.label}"`;

async function press(page, key) {
    await page.keyboard.press(key);
    await page.waitForTimeout(220);
    return where(page);
}

/** The rail icons on screen, top to bottom. */
function railIcons(page) {
    return page.evaluate(() => [...document.querySelectorAll('.app-rail a[href], .app-rail button')]
        .filter((e) => e.getBoundingClientRect().width > 0)
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
        .map((e) => (e.getAttribute('aria-label') || e.innerText).trim()));
}

async function open(page, path) {
    await page.goto(URL_ + path, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!window.__tvShell && !!document.querySelector('.app-rail a[href]'));
    await page.waitForTimeout(1200);
}

async function focusRail(page, index) {
    await page.evaluate((i) => {
        const icons = [...document.querySelectorAll('.app-rail a[href], .app-rail button')]
            .filter((e) => e.getBoundingClientRect().width > 0)
            .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
        icons[i < 0 ? icons.length + i : i].focus();
    }, index);
    await page.waitForTimeout(150);
}

/** A synthetic Xtream source from the mock provider, so the rail shows the section icons. */
async function addSource(page) {
    await open(page, '/workspace/sources');
    await page.getByRole('button', { name: 'Add Xtream', exact: true }).click();
    const dialog = page.locator('mat-dialog-container');
    await dialog.waitFor();
    for (const [name, value] of [['title', 'Synthetic portal'], ['serverUrl', PROVIDER], ['username', 'user'], ['password', 'pass']]) {
        await dialog.locator(`input[formcontrolname="${name}"]`).fill(value);
    }
    await dialog.getByRole('button', { name: 'Add playlist', exact: true }).click();
    await page.waitForURL(/\/workspace\/xtreams\/[^/]+\//, { timeout: 15000 });
    return new URL(page.url()).pathname.replace(/\/[^/]+$/, '');
}

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    const page = await context.newPage();
    console.log('0. no source yet: Right from the rail enters the welcome (a role="status" region)');
    await open(page, '/workspace/sources');
    for (const index of [0, -1]) {
        await focusRail(page, index);
        const from = (await where(page)).label;
        const right = await press(page, 'ArrowRight');
        check(right.zone === 'content' && right.visible, `Sources (empty): Right from "${from}" enters the content (${say(right)})`);
    }
    const source = await addSource(page);
    const pages = [
        ['Dashboard', '/workspace/dashboard'],
        ['Live TV', source + '/live'],
        ['Movies', source + '/vod'],
        ['Recently added', source + '/recently-added'],
        ['Recently viewed', '/workspace/global-recent'],
        ['Settings', '/workspace/settings'],
    ];

    console.log('1. rail: Down walks every icon in order and stops on the last; Up stops on the first');
    for (const [name, path] of pages) {
        await open(page, path);
        const icons = await railIcons(page);
        await focusRail(page, 0);
        const visited = [(await where(page)).label];
        let leftRail = null;
        let hidden = null;
        for (let i = 0; i < icons.length; i++) {
            const w = await press(page, 'ArrowDown');
            if (w.zone !== 'rail') {
                leftRail = leftRail || say(w);
                break;
            }
            if (!w.visible) hidden = hidden || say(w);
            visited.push(w.label);
        }
        check(!leftRail && visited.join(' > ') === [...icons, icons[icons.length - 1]].join(' > '),
            `${name}: Down from "${icons[0]}" reaches "${icons[icons.length - 1]}" icon by icon and stays` +
            (leftRail ? ` (left the rail to ${leftRail})` : ` (${visited.join(' > ')})`));
        check(!hidden, `${name}: the focus is visible on every rail icon` + (hidden ? ` (not on ${hidden})` : ''));
        await focusRail(page, 0);
        const up = await press(page, 'ArrowUp');
        check(up.zone === 'rail' && up.label === icons[0], `${name}: Up on the first icon stays there (${say(up)})`);
    }

    console.log('2. rail: Right enters the content, Left at its edge returns to the current section icon');
    for (const [name, path] of pages) {
        await open(page, path);
        for (const index of [0, -1]) {
            await focusRail(page, index);
            const from = (await where(page)).label;
            const right = await press(page, 'ArrowRight');
            check(right.zone === 'content' && right.visible, `${name}: Right from "${from}" enters the content (${say(right)})`);
            if (right.zone !== 'content') continue;
            let back = right;
            for (let i = 0; i < 6 && back.zone === 'content'; i++) back = await press(page, 'ArrowLeft');
            const current = await page.evaluate(() => {
                const mark = document.querySelector('.app-rail [aria-current="page"], .app-rail .is-active');
                return mark ? (mark.getAttribute('aria-label') || mark.innerText).trim() : null;
            });
            check(back.zone === 'rail' && (!current || back.label === current),
                `${name}: Left from the content returns to the rail on "${current || 'any icon'}" (${say(back)})`);
        }
    }

    console.log('3. content: Up and Down never enter the rail; Up from the top reaches the top bar');
    for (const [name, path] of pages) {
        await open(page, path);
        await focusRail(page, 0);
        let w = await press(page, 'ArrowRight');
        if (w.zone !== 'content') {
            check(false, `${name}: could not enter the content to test Up (${say(w)})`);
            continue;
        }
        let up = w;
        for (let i = 0; i < 12 && up.zone === 'content'; i++) up = await press(page, 'ArrowUp');
        check(up.zone === 'header' && up.visible, `${name}: Up from the content reaches the top bar (${say(up)})`);
        const down = await press(page, 'ArrowDown');
        check(down.zone === 'content' && down.visible, `${name}: Down from the top bar returns to the content (${say(down)})`);
        let last = down;
        let enteredRail = null;
        for (let i = 0; i < 25 && last.zone === 'content'; i++) {
            last = await press(page, 'ArrowDown');
            if (last.zone === 'rail') enteredRail = say(last);
        }
        check(!enteredRail, `${name}: Down through the content never enters the rail` + (enteredRail ? ` (went to ${enteredRail})` : ''));
    }

    console.log('4. top bar: Down returns to the content from every top-bar control');
    for (const [name, path] of pages) {
        await open(page, path);
        const count = await page.locator('app-workspace-shell-header :is(a[href], button, input):visible').count();
        for (let i = 0; i < count; i++) {
            const control = page.locator('app-workspace-shell-header :is(a[href], button, input):visible').nth(i);
            if (await control.isDisabled().catch(() => true)) continue;
            await control.focus();
            await page.waitForTimeout(120);
            const from = await where(page);
            if (from.zone !== 'header') continue;
            const down = await press(page, 'ArrowDown');
            check(down.zone !== 'rail', `${name}: Down from the top bar's "${from.label}" does not enter the rail (${say(down)})`);
            await page.keyboard.press('Escape');
        }
    }

    console.log('5. lists: Down on the last entry of a content list stays out of the rail');
    await open(page, '/workspace/sources');
    // The source-type filters: the last one (Stalker) sits above nothing but the rail's bottom icons.
    const focusedFilter = await page.evaluate(() => {
        const filter = [...document.querySelectorAll('button, a[href], [role="button"], [role="tab"]')]
            .find((e) => !e.closest('.app-rail, app-workspace-shell-header') && /\bStalker\b/.test(e.innerText || '') &&
                e.getBoundingClientRect().width > 0);
        filter?.focus();
        return !!filter;
    });
    if (focusedFilter) {
        await page.waitForTimeout(150);
        const from = await where(page);
        const down = await press(page, 'ArrowDown');
        check(down.zone !== 'rail', `Sources: Down from "${from.label}" stays out of the rail (${say(down)})`);
    } else {
        check(false, 'Sources: the Stalker filter is on screen');
    }
    await page.screenshot({ path: join(SHOTS, `${width}x${height}-sources.png`) });
    await context.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
