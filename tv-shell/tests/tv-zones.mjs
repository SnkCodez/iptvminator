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
 *   long lists                 (mock user `many`) Up and Left leave the content only from its
 *                              first row / item, after scrolling back through every category,
 *                              section and item, even when the rows above are not drawn yet
 *   Settings → General         (Android shell) Right from the section list reaches the shell
 *                              settings button, Down from it reaches Language, never the list
 *   Settings, every section    Down passes every option to the last one, which stays on screen;
 *                              Down there stays, Up returns to the option above (never the list)
 *   Settings, fast and held    Down / Up pressed fast step exactly one option per press; a held
 *                              Down skips none and stops soon after its release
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
// `--only open`, `--only long`, `--only settings`, `--only fast`, `--only system` or `--only up`: just that block, while working on it (CI runs everything).
const ONLY = opt('--only', null);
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
const KEY_DIR = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
// Focus tests evaluated in the page (open and return): the main action, an exact label, a name inside the label.
const PRIMARY = 'button.play-btn:not(.play-btn--secondary)';
const IS_PRIMARY = `return a.matches('${PRIMARY}');`;
const IS_LABEL = "return (a.getAttribute('aria-label') || a.innerText || '').replace(/\\s+/g, ' ').trim() === arg;";
const HAS_NAME = "return (a.getAttribute('aria-label') || a.innerText || '').replace(/\\s+/g, ' ').includes(arg);";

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
    if (ONLY === 'open') {
        await openAndReturn(width, height);
        continue;
    }
    if (ONLY === 'long') {
        await longLists(width, height);
        continue;
    }
    if (ONLY === 'settings') {
        await settingsGeneral(width, height);
        await settingsSectionsEnd(width, height);
        continue;
    }
    if (ONLY === 'fast') {
        await settingsFastKeys(width, height);
        continue;
    }
    if (ONLY === 'system') {
        await settingsSystemPair(width, height);
        continue;
    }
    if (ONLY === 'up') {
        await settingsUpWalk(width, height);
        continue;
    }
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
    await longLists(width, height);
    await openAndReturn(width, height);
    await settingsGeneral(width, height);
    await settingsSectionsEnd(width, height);
    await settingsFastKeys(width, height);
    await settingsSystemPair(width, height);
    await settingsUpWalk(width, height);
}

// ------------------------------------------------------- Settings → General
// In the Android shell, General shows a button that opens the shell's native settings. It used to
// sit in the page header, in the content's left column, with every control below it in the right
// column: Down found nothing in its column, scrolled the button off screen and then fell back to
// the section list. The button now has its own row, in the controls column.

async function settingsGeneral(width, height) {
    console.log('S. Settings → General (Android shell): Right reaches the shell settings button, Down reaches Language');
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false, serviceWorkers: 'block' });
    await context.addInitScript(() => {
        window.TvShell = { postMessage() {} };
    });
    const page = await context.newPage();
    await open(page, '/workspace/settings/general');
    const button = page.locator('[data-test-id="open-android-shell-settings"]');
    check(await button.count() === 1, 'General shows the Android shell settings button');
    const onScreen = () => button.evaluate((b) => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight;
    });
    const focusedIs = (selector) => page.evaluate((s) => !!document.activeElement?.matches(s), selector);
    await page.locator('[data-test-id="settings-section-general"]').focus();
    await page.waitForTimeout(150);
    const right = await press(page, 'ArrowRight');
    check(await focusedIs('[data-test-id="open-android-shell-settings"]'),
        `Right from "General" reaches the shell settings button (${say(right)})`);
    check(right.visible && await onScreen(), `the shell settings button is on screen with the focus ring (${say(right)})`);
    const down = await press(page, 'ArrowDown');
    // The language control is a mat-select labelled by the Language heading.
    check(await focusedIs('mat-select[aria-labelledby~="language-label"]'),
        `Down from the shell settings button reaches Language (${say(down)})`);
    check(!(await focusedIs('.settings-section-item')), `Down never returns to the section list (${say(down)})`);
    check(down.visible, `the focus ring is on screen (${say(down)})`);
    const up = await press(page, 'ArrowUp');
    check(await focusedIs('[data-test-id="open-android-shell-settings"]') && await onScreen(),
        `Up from Language returns to the shell settings button, on screen (${say(up)})`);
    await page.screenshot({ path: join(SHOTS, `${width}x${height}-settings-general.png`) });
    await context.close();
}

// ------------------------------------------------- Settings → the end of every section
// Down at the end of a section's options used to fall back to the nearest element anywhere, and
// that was the section list on the left ("About", "Connectivity"); Up then moved in that list. Down
// now walks every option of the section to its last one, which stays on screen, and stops there.

/** The focused element: a stable id, where it is (section list, options, elsewhere) and whether it shows. */
function settingsStop(page) {
    return page.evaluate(() => {
        const list = 'app-workspace-settings-context-panel';
        const a = document.activeElement;
        if (!a || a === document.body) return { id: null, zone: 'none', label: '(nothing)' };
        if (!a.dataset.zonesTestId) a.dataset.zonesTestId = String(Math.random()).slice(2);
        const content = document.querySelector('.settings-content');
        const r = a.getBoundingClientRect();
        const base = content ? content.getBoundingClientRect().top : 0;
        // The centre of the element shows the element itself (not the update notice or a toast).
        const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        return {
            id: a.dataset.zonesTestId,
            zone: a.closest(list) ? 'section list' : content && content.contains(a) ? 'options'
                : a.closest('app-workspace-shell-header') ? 'top bar' : 'elsewhere',
            label: (a.getAttribute('aria-label') || a.innerText || a.tagName).replace(/\s+/g, ' ').trim().slice(0, 40),
            top: r.top - base,
            bottom: r.bottom - base,
            onScreen: r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && !!hit && (a.contains(hit) || hit.contains(a)),
            ring: a.classList.contains('tv-focus') || !!a.closest('.tv-focus'),
            scroll: scrollOf(a),
        };
        // The scroll of the focused element's scrolling ancestors and the page.
        function scrollOf(el) {
            let sum = document.scrollingElement.scrollTop;
            for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
                if (n.scrollHeight > n.clientHeight) sum += n.scrollTop;
            }
            return Math.round(sum);
        }
    });
}

/** Every control of the section the remote can stop on (shared by the walk's start and its check). */
function optionSelector() {
    return 'a[href], button, input:not([type="hidden"]), select, textarea, [role="combobox"], [role="switch"], [role="slider"]';
}

/** The options of the section: every control the remote can stop on, top to bottom (offsets in the section). */
function sectionOptions(page) {
    return page.evaluate((selector) => {
        const content = document.querySelector('.settings-content');
        if (!content) return [];
        const base = content.getBoundingClientRect().top;
        return [...content.querySelectorAll(selector)]
            .filter((e) => {
                const r = e.getBoundingClientRect();
                const s = getComputedStyle(e);
                return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && !e.disabled &&
                    e.getAttribute('aria-disabled') !== 'true' && !e.closest('[aria-hidden="true"], .cdk-visually-hidden');
            })
            .map((e) => {
                const r = e.getBoundingClientRect();
                return { label: (e.getAttribute('aria-label') || e.innerText || e.tagName).replace(/\s+/g, ' ').trim().slice(0, 40), top: r.top - base, bottom: r.bottom - base };
            })
            .sort((a, b) => a.top - b.top);
    }, optionSelector());
}

/**
 * Press `key` and wait until the focus and the scroll settle, as a person does between presses: a
 * move that first scrolls looks again after the scroll, and a second press before that moves twice.
 */
async function settledPress(page, key) {
    await page.keyboard.press(key);
    let last = null;
    for (let i = 0; i < 20; i++) {
        await page.waitForTimeout(150);
        const s = await settingsStop(page);
        if (last && s.id === last.id && s.scroll === last.scroll) return s;
        last = s;
    }
    return last;
}

/** Focus the section's first option (the entry from the section list lands level with the link). */
function focusFirstOption(page) {
    return page.evaluate((selector) => {
        const content = document.querySelector('.settings-content');
        // The same filter as sectionOptions, so the walk starts on the first option it counts.
        const first = content && [...content.querySelectorAll(selector)]
            .filter((e) => {
                const r = e.getBoundingClientRect();
                return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden' && !e.disabled &&
                    e.getAttribute('aria-disabled') !== 'true' && !e.closest('[aria-hidden="true"], .cdk-visually-hidden');
            })
            .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
        first?.focus();
        return !!first;
    }, optionSelector());
}

/**
 * Press `key` (settled) from the focused option until the focus leaves the options or stays put:
 * the options it stopped on, start included, and where it went if it left.
 */
async function walkSection(page, key) {
    const stops = [await settingsStop(page)];
    let left = null;
    let still = 0;
    for (let i = 0; i < 120; i++) {
        const s = await settledPress(page, key);
        if (s.zone !== 'options') {
            left = s;
            break;
        }
        // The same option again: the press scrolled the page (text beside the option) or stopped.
        const before = stops[stops.length - 1];
        if (s.id === before.id) {
            if (s.scroll !== before.scroll) {
                still = 0;
                before.scroll = s.scroll;
            } else if (++still >= 3) {
                break;
            }
            continue;
        }
        still = 0;
        stops.push(s);
    }
    return { stops, left };
}

/** Do two stops or options share a row (offsets in the section, independent of the scroll)? */
function overlaps(a, b) {
    return a.bottom > b.top + 1 && a.top < b.bottom - 1;
}

async function settingsSectionsEnd(width, height) {
    console.log('T. Settings, every section: Down walks every option to the last one and stays; Up returns to the option above');
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false, serviceWorkers: 'block' });
    await context.addInitScript(() => {
        window.TvShell = { postMessage() { /* the Android shell's bridge: nothing to do in Chromium */ } };
    });
    const page = await context.newPage();
    await open(page, '/workspace/settings/general');
    const sections = await page.evaluate(() => [...document.querySelectorAll('[data-test-id^="settings-section-"]')]
        .map((e) => e.getAttribute('data-test-id').slice('settings-section-'.length))
        .filter((id) => !id.startsWith('matches-')));
    check(sections.length >= 6, `the section list shows the sections (${sections.join(', ')})`);
    for (const id of sections) {
        await open(page, '/workspace/settings/' + id);
        if (!page.url().endsWith('/settings/' + id)) {
            console.log(`    ${id}: not offered on the TV (opens ${new URL(page.url()).pathname})`);
            continue;
        }
        if (!(await focusFirstOption(page))) {
            // About in the browser and the TV shows text only (updating is in the desktop app).
            console.log(`    ${id}: no options to walk on the TV`);
            continue;
        }
        await page.waitForTimeout(200);
        const { stops, left } = await walkSection(page, 'ArrowDown');
        const last = stops[stops.length - 1];
        check(!left, `${id}: Down never leaves the options` + (left ? ` (from "${last.label}" to [${left.zone}] "${left.label}")` : ''));
        const options = await sectionOptions(page);
        // Scroll-independent offsets: an option is passed when a stop sits on its row.
        const missed = options.filter((o) => !stops.some((s) => overlaps(s, o)));
        check(missed.length === 0, `${id}: Down passes every option (${stops.length} stops)` +
            (missed.length ? ` — skipped: ${missed.slice(0, 4).map((o) => `"${o.label}"`).join(', ')}` : ''));
        const bottom = options.length ? options[options.length - 1] : null;
        const lastRow = options.filter((o) => bottom && overlaps(o, bottom) || bottom && o.bottom >= bottom.bottom - 1);
        check(!!bottom && lastRow.some((o) => overlaps(last, o)),
            `${id}: Down ends on the last option ("${last.label}"${bottom ? `, last is "${bottom.label}"` : ''})`);
        const end = await settingsStop(page);
        check(end.id === last.id && end.onScreen && end.ring, `${id}: the last option is on screen with the focus ring (${end.label})`);
        const after = await settledPress(page, 'ArrowDown');
        check(after.id === last.id && after.scroll === end.scroll,
            `${id}: Down once more stays on "${last.label}" ([${after.zone}] "${after.label}")`);
        const up = await settledPress(page, 'ArrowUp');
        const previous = stops.length > 1 ? stops[stops.length - 2] : null;
        // With a single option there is nothing above it in the section: Up leaves it upwards, to the
        // top bar or a notice above the sections (a library retry, a restart notice), never the list.
        check(previous ? up.zone === 'options' && up.id !== last.id && overlaps(up, previous)
            : (up.zone === 'top bar' || up.zone === 'elsewhere') && up.top < last.top,
            `${id}: Up returns to ${previous ? `the option above ("${previous.label}")` : 'the top bar'} ([${up.zone}] "${up.label}")`);
        await page.screenshot({ path: join(SHOTS, `${width}x${height}-settings-end-${id}.png`) });
    }
    await context.close();
}

// ------------------------------------------------- Settings → Up from the end
// Up from an option with nothing straight above it scrolled the page to its top and then took the
// nearest option on screen: in Appearance, Up from the last option jumped over the accent row, the
// light/dark pair and rows of theme cards. Up from the last option now walks back through every row
// Down passed, in reverse, and skips none (whatever the number of rows of the section).

async function settingsUpWalk(width, height) {
    console.log('W. Settings, every section: Up from the last option walks back through every row Down passed, skipping none');
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false, serviceWorkers: 'block' });
    await context.addInitScript(() => {
        window.TvShell = { postMessage() { /* the Android shell's bridge: nothing to do in Chromium */ } };
    });
    const page = await context.newPage();
    await open(page, '/workspace/settings/general');
    const sections = await page.evaluate(() => [...document.querySelectorAll('[data-test-id^="settings-section-"]')]
        .map((e) => e.getAttribute('data-test-id').slice('settings-section-'.length))
        .filter((id) => !id.startsWith('matches-')));
    check(sections.length >= 6, `the section list shows the sections (${sections.join(', ')})`);
    // The System theme (the default) shows its light/dark pair; Appearance once more with another
    // theme, without the pair, so both layouts of the section are walked.
    const visiblePair = () => page.evaluate(() => [...document.querySelectorAll('.system-pair__option')]
        .filter((e) => e.getBoundingClientRect().width > 1).length);
    for (const id of [...sections, 'appearance (another theme)']) {
        const other = id.endsWith('(another theme)');
        await open(page, '/workspace/settings/' + id.split(' ')[0]);
        if (id === 'appearance') {
            const pair = await visiblePair();
            check(pair >= 2, `appearance: the System theme shows its light/dark pair (${pair} choices)`);
        }
        if (other) {
            const card = page.locator('.theme-palette:not(.theme-palette--system)').first();
            await card.focus();
            await page.keyboard.press('Enter');
            await page.waitForTimeout(500);
            const pair = await visiblePair();
            check(pair === 0, `appearance: with another theme the light/dark pair is gone (${pair} choices)`);
        }
        if (!page.url().endsWith('/settings/' + id.split(' ')[0]) || !(await focusFirstOption(page))) {
            console.log(`    ${id}: no options to walk on the TV`);
            continue;
        }
        await page.waitForTimeout(200);
        const down = (await walkSection(page, 'ArrowDown')).stops;
        if (down.length < 2) {
            console.log(`    ${id}: a single option, nothing to walk back`);
            continue;
        }
        const { stops: up, left } = await walkSection(page, 'ArrowUp');
        const path = (stops) => stops.map((s) => `"${s.label}"`).join(' > ');
        // Rows, not elements: in a grid Up may come back through another card of the same row.
        const skipped = down.filter((d) => !up.some((u) => overlaps(u, d)));
        check(skipped.length === 0, `${id}: Up from "${down[down.length - 1].label}" passes every row Down passed (${down.length} down, ${up.length} up)` +
            (skipped.length ? ` — skipped ${path(skipped.slice(0, 4))}; Up went ${path(up)}` : ''));
        const options = await sectionOptions(page);
        const missed = options.filter((o) => !up.some((u) => overlaps(u, o)));
        check(missed.length === 0, `${id}: Up passes every option row` +
            (missed.length ? ` — missed ${missed.slice(0, 4).map((o) => `"${o.label}"`).join(', ')}` : ''));
        const backwards = up.findIndex((u, i) => i > 0 && u.top > up[i - 1].top + 1);
        check(backwards < 0, `${id}: Up never moves down` +
            (backwards < 0 ? '' : ` (from "${up[backwards - 1].label}" to "${up[backwards].label}")`));
        check(overlaps(up[up.length - 1], down[0]), `${id}: Up ends on the first row ("${up[up.length - 1].label}", first is "${down[0].label}")`);
        // Past the first option Up leaves the section upwards (the top bar or a notice above it),
        // never into the section list, and is never stuck there.
        check(!!left && (left.zone === 'top bar' || left.zone === 'elsewhere'),
            `${id}: Up from the first option leaves upwards, to the top bar` +
            (left ? ` ([${left.zone}] "${left.label}")` : ' (it stayed)'));
    }
    await context.close();
}

// --------------------------------------------- Settings → fast and held keys
// With nothing straight below, a move scrolls the page and looks again 60 ms later, until the next
// option shows. A second press during that search moved too: two steps for one press, an option
// skipped. Every press is exactly one step now, and a held key stops soon after its release.

/** Start recording every focus change (with a stable id and the time) on the page. */
function recordFocus(page) {
    return page.evaluate(() => {
        window.__zonesFocusLog = [];
        if (window.__zonesFocusListener) return;
        window.__zonesFocusListener = (e) => {
            const a = e.target;
            if (!a.dataset.zonesTestId) a.dataset.zonesTestId = String(Math.random()).slice(2);
            window.__zonesFocusLog.push({
                id: a.dataset.zonesTestId,
                at: performance.now(),
                label: (a.getAttribute('aria-label') || a.innerText || a.tagName).replace(/\s+/g, ' ').trim().slice(0, 40),
            });
        };
        document.addEventListener('focusin', window.__zonesFocusListener);
    });
}

function focusLog(page) {
    return page.evaluate(() => window.__zonesFocusLog || []);
}

/**
 * Focus a recorded element again (by its id), from the top of the page, and let the page settle:
 * the same element always starts at the same place on screen, so a run and its reference match.
 */
async function refocus(page, id) {
    await page.evaluate((id) => {
        // Instant: the page scrolls smoothly, and a smooth scroll to the top would end after the
        // focus, leaving a low option off screen.
        const el = document.querySelector(`[data-zones-test-id="${id}"]`);
        for (let n = el?.parentElement; n; n = n.parentElement) n.scrollTo({ top: 0, behavior: 'instant' });
        document.scrollingElement.scrollTo({ top: 0, behavior: 'instant' });
        el?.focus({ preventScroll: true });
        el?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }, id);
    await page.waitForTimeout(600);
}

/** The path `count` settled presses of `key` take from the focused element (its ids, start included). */
async function settledPath(page, key, count) {
    let last = await settingsStop(page);
    const path = [last.id];
    path.presses = 0; // the presses that did something (a press may only scroll text into view)
    path.labels = [last.label];
    for (let i = 0; i < count; i++) {
        const s = await settledPress(page, key);
        if (s.id === last.id && s.scroll === last.scroll) break; // the end of the section
        path.presses += 1;
        if (s.id !== last.id) {
            path.push(s.id);
            path.labels.push(s.label);
        }
        last = s;
    }
    return path;
}

/** Wait until the focus and the scroll stay put. */
async function settle(page) {
    let last = await settingsStop(page);
    for (let i = 0; i < 30; i++) {
        await page.waitForTimeout(150);
        const s = await settingsStop(page);
        if (s.id === last.id && s.scroll === last.scroll) return s;
        last = s;
    }
    return last;
}

async function settingsFastKeys(width, height) {
    console.log('U. Settings: Down / Up pressed fast step exactly one option per press; a held Down skips none');
    const PAIR_GAP_MS = 300; // the second press while the first one's page scroll is still searching
    const TAP_GAP_MS = 110; // a quick person: about 9 presses a second, without waiting for the page
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false, serviceWorkers: 'block' });
    await context.addInitScript(() => {
        window.TvShell = { postMessage() { /* the Android shell's bridge: nothing to do in Chromium */ } };
    });
    const page = await context.newPage();

    /**
     * From `from`: do fast presses of `key` move exactly like `count` settled ones? Where the
     * settled presses reached the end sooner, one more fast press checks that the focus stays.
     */
    async function fastMatchesSettled(from, key, count, gap) {
        await refocus(page, from);
        const path = await settledPath(page, key, count);
        const want = path.slice(1);
        const presses = path.presses + (path.presses < count ? 1 : 0);
        await refocus(page, from);
        await recordFocus(page);
        for (let i = 0; i < presses; i++) {
            await page.keyboard.press(key);
            await page.waitForTimeout(gap);
        }
        await settle(page);
        const log = await focusLog(page);
        return { ok: log.map((f) => f.id).join(' ') === want.join(' '), want: want.length, log, wanted: path.labels.slice(1) };
    }

    for (const id of ['appearance', 'playback']) {
        await open(page, '/workspace/settings/' + id);
        if (!(await focusFirstOption(page))) {
            check(false, `${id}: the section shows an option`);
            continue;
        }
        await page.waitForTimeout(300);
        const start = (await settingsStop(page)).id;
        const all = await settledPath(page, 'ArrowDown', 60);
        // Two presses from every option, Down and Up, the page at its top as on arrival (the
        // last options included: there the second press must stay).
        for (const key of ['ArrowDown', 'ArrowUp']) {
            const name = key === 'ArrowDown' ? 'Down' : 'Up';
            const froms = all;
            const wrong = [];
            for (const from of froms) {
                const run = await fastMatchesSettled(from, key, 2, PAIR_GAP_MS);
                if (!run.ok) wrong.push(`${run.want} presses: ${run.log.length} moves ${run.log.map((f) => f.label).join(' > ') || 'none'}`);
            }
            check(wrong.length === 0, `${id}: two quick ${name} presses from each of ${froms.length} options step exactly two (fewer at the end)` +
                (wrong.length ? ` — ${wrong.length} wrong, e.g. ${wrong.slice(0, 2).join('; ')}` : ''));
        }
        // The whole section in quick taps, down and back up.
        for (const [key, from] of [['ArrowDown', start], ['ArrowUp', all[all.length - 1]]]) {
            const run = await fastMatchesSettled(from, key, 60, TAP_GAP_MS);
            check(run.ok, `${id}: ${run.want} quick ${key === 'ArrowDown' ? 'Down' : 'Up'} taps step ${run.want} options, one each` +
                (run.ok ? '' : ` (${run.log.length} moves: ${run.log.map((f) => f.label).join(' > ') || 'none'};` +
                    ` one at a time: ${run.wanted.join(' > ')})`));
        }
        // Held: the keyboard repeats every 50 ms for 3 s, then the key is released.
        await refocus(page, start);
        await recordFocus(page);
        for (let i = 0; i < 60; i++) {
            await page.keyboard.down('ArrowDown');
            await page.waitForTimeout(50);
        }
        await page.keyboard.up('ArrowDown');
        const released = await page.evaluate(() => performance.now());
        await settle(page);
        const log = await focusLog(page);
        const seen = log.map((f) => f.id);
        const prefix = all.slice(1, seen.length + 1);
        // 3 s of repeats cover at least five options (or the whole section): a held key that
        // stopped after a step or two would not pass.
        check(seen.length >= Math.min(all.length - 1, 5) && seen.join(' ') === prefix.join(' '),
            `${id}: a held Down passes the options in order, skipping none (${seen.length} of ${all.length - 1})` +
            (seen.join(' ') === prefix.join(' ') ? '' : ` — went ${log.map((f) => f.label).join(' > ')}`));
        const after = log.filter((f) => f.at > released + 400);
        check(after.length === 0, `${id}: the focus stops soon after the key is released` +
            (after.length ? ` (${after.length} more moves after 400 ms: ${after.map((f) => f.label).join(' > ')})` : ''));
    }
    await context.close();
}

// ------------------------------------- Settings → Appearance, the System theme's pair
// With the System theme, Appearance shows which theme to use in light and in dark mode: two rows of
// choices (a radio group each) that wrap. A choice with nothing straight below it (at 1280×720 the
// bottom-left one, the accent row sits further right) counted as the end of a list, and Down only
// scrolled the page. Down from every choice now reaches an option below it, and Up comes back.

async function settingsSystemPair(width, height) {
    console.log('V. Settings → Appearance, System theme: Down from every light/dark choice reaches an option below, Up returns');
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false, serviceWorkers: 'block' });
    await context.addInitScript(() => {
        window.TvShell = { postMessage() { /* the Android shell's bridge: nothing to do in Chromium */ } };
    });
    const page = await context.newPage();
    await open(page, '/workspace/settings/appearance');
    const system = page.locator('.theme-palette--system');
    if ((await system.count()) !== 1) {
        check(false, 'Appearance shows the System theme');
        await context.close();
        return;
    }
    if (!(await system.evaluate((e) => e.classList.contains('theme-palette--selected')))) {
        await system.focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(500);
    }
    // Ids for every choice, whatever rows the section has around them.
    const choices = await page.evaluate(() => [...document.querySelectorAll('.system-pair__option')]
        .filter((e) => e.getBoundingClientRect().width > 1)
        .map((e) => {
            if (!e.dataset.zonesTestId) e.dataset.zonesTestId = String(Math.random()).slice(2);
            return e.dataset.zonesTestId;
        }));
    check(choices.length >= 2, `the System theme shows its light and dark choices (${choices.length})`);
    const stuck = [];
    const noReturn = [];
    for (const id of choices) {
        await refocus(page, id);
        const from = await settingsStop(page);
        const down = await settledPress(page, 'ArrowDown');
        if (down.zone !== 'options' || down.id === from.id || down.top < from.bottom - 1) {
            stuck.push(`"${from.label}" to [${down.zone}] "${down.label}"`);
            continue;
        }
        const up = await settledPress(page, 'ArrowUp');
        const isChoice = await page.evaluate(() => !!document.activeElement?.matches('.system-pair__option'));
        if (!isChoice) noReturn.push(`"${from.label}" > "${down.label}" > [${up.zone}] "${up.label}"`);
    }
    check(stuck.length === 0, `Down from each of ${choices.length} choices reaches an option below it` +
        (stuck.length ? ` — not from ${stuck.join(', ')}` : ''));
    check(noReturn.length === 0, 'Up from there returns to a light/dark choice' +
        (noReturn.length ? ` — not ${noReturn.join(', ')}` : ''));
    // The theme cards are a radio group that wraps too: Down from every card reaches an option
    // below (from System, the wide card under the others: the light/dark choices).
    const cards = await page.evaluate(() => [...document.querySelectorAll('.theme-palette')]
        .filter((e) => e.getBoundingClientRect().width > 1)
        .map((e) => {
            if (!e.dataset.zonesTestId) e.dataset.zonesTestId = String(Math.random()).slice(2);
            return e.dataset.zonesTestId;
        }));
    const cardStuck = [];
    for (const id of cards) {
        await refocus(page, id);
        const from = await settingsStop(page);
        const down = await settledPress(page, 'ArrowDown');
        if (down.zone !== 'options' || down.id === from.id || down.top < from.bottom - 1) {
            cardStuck.push(`"${from.label}" to [${down.zone}] "${down.label}"`);
        }
    }
    check(cards.length > 0 && cardStuck.length === 0, `Down from each of ${cards.length} theme cards reaches an option below it` +
        (cardStuck.length ? ` — not from ${cardStuck.join(', ')}` : ''));
    await page.screenshot({ path: join(SHOTS, `${width}x${height}-settings-system-pair.png`) });
    await context.close();
}

// ----------------------------------------------------------- open and return
// OK opens something; the new page's main action (Play / Continue) gets the focus, also on a slow
// TV where the details are drawn seconds later; Back returns to the exact entry that opened it.

/** Focus the first visible element matching `selector` (optionally whose text matches `text`) outside the rail and top bar. */
async function focusFirstMatch(page, selector, text) {
    const label = await page.evaluate(([selector, source]) => {
        const re = source ? new RegExp(source) : null;
        const el = [...document.querySelectorAll(selector)].find((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && !e.closest('.app-rail, app-workspace-shell-header') &&
                (!re || re.test(e.getAttribute('aria-label') || e.innerText || ''));
        });
        // Below the fold (an episode further down): bring it in first, as moving to it would.
        el?.scrollIntoView({ block: 'nearest' });
        el?.focus();
        return el ? (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim() : null;
    }, [selector, text ? text.source : null]);
    await page.waitForTimeout(250);
    return label;
}

/** Hide the details for `ms` after the next OK, like a TV box that draws them seconds later. */
function slowTv(page, ms) {
    return page.evaluate((ms) => {
        const style = document.createElement('style');
        style.id = 'zones-test-slow-tv';
        style.textContent = 'app-portal-detail-shell, app-portal-inline-player { display: none !important; }';
        document.addEventListener('keydown', function once(e) {
            if (e.key !== 'Enter') return;
            document.removeEventListener('keydown', once, true);
            document.head.appendChild(style);
            setTimeout(() => style.remove(), ms);
        }, true);
    }, ms);
}

/** Poll for up to `ms`: does the focus satisfy `test` (evaluated in the page)? Also reports any stop in the rail. */
/** Leaving fullscreen playback takes two Backs (the first shows "press Back again"). */
async function backTwice(page) {
    await page.keyboard.press('F9');
    await page.waitForTimeout(300);
    await page.keyboard.press('F9');
}

async function waitForFocus(page, ms, test, arg) {
    let inRail = null;
    const start = Date.now();
    while (Date.now() - start < ms) {
        const s = await page.evaluate(([source, arg]) => {
            const a = document.activeElement;
            const ok = !!a && a !== document.body && new Function('a', 'arg', source)(a, arg) &&
                (a.classList.contains('tv-focus') || !!a.closest('.tv-focus'));
            return {
                ok,
                rail: !!a && !!a.closest('.app-rail'),
                label: a && a !== document.body ? (a.getAttribute('aria-label') || a.innerText || a.tagName).replace(/\s+/g, ' ').trim().slice(0, 50) : '(nothing)',
            };
        }, [test, arg]);
        if (s.rail && !inRail) inRail = s.label;
        if (s.ok) return { ok: true, label: s.label, inRail };
        await page.waitForTimeout(150);
    }
    const last = await stop(page, 'down');
    return { ok: false, label: last.label, inRail };
}

/** OK on the focused entry: Play gets the focus (never the rail meanwhile); Back returns to the entry. */
async function openDetails(page, name, label) {
    if (!label) {
        check(false, `${name}: an entry to open is on screen`);
        return;
    }
    await slowTv(page, 3000);
    await page.keyboard.press('Enter');
    const open = await waitForFocus(page, 10000, IS_PRIMARY);
    check(!open.inRail, `${name}: while the details load the focus never jumps to the left bar` + (open.inRail ? ` (went to "${open.inRail}")` : ''));
    check(open.ok, `${name}: OK on "${label.slice(0, 40)}" lands on the main action` + (open.ok ? ` ("${open.label}")` : ` (ended on "${open.label}")`));
    await page.keyboard.press('F9');
    const back = await waitForFocus(page, 8000, IS_LABEL, label);
    check(back.ok, `${name}: Back returns to "${label.slice(0, 40)}"` + (back.ok ? '' : ` (ended on "${back.label}")`));
}

async function openAndReturn(width, height) {
    console.log(`\n7. open and return (${width}×${height}): OK lands on Play, Back on the opened entry, on a slow TV`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    const page = await context.newPage();
    await open(page, '/workspace/sources');
    await page.getByRole('button', { name: 'Add Xtream', exact: true }).click();
    const dialog = page.locator('mat-dialog-container');
    await dialog.waitFor();
    // `slow`: the large catalog whose movie and series details answer 2.5 s late.
    for (const [name, value] of [['title', 'Slow portal'], ['serverUrl', PROVIDER], ['username', 'slow'], ['password', 'pass']]) {
        await dialog.locator(`input[formcontrolname="${name}"]`).fill(value);
    }
    await dialog.getByRole('button', { name: 'Add playlist', exact: true }).click();
    await page.waitForURL(/\/workspace\/xtreams\/[^/]+\//, { timeout: 20000 });
    const id = new URL(page.url()).pathname.split('/')[3];
    const source = `/workspace/xtreams/${id}`;
    for (const type of ['vod', 'series', 'live']) await open(page, `${source}/${type}`);
    await page.evaluate((playlistId) => {
        const now = Date.now();
        const recent = [];
        for (let i = 1; i <= 6; i++) {
            for (const [type, base] of [['movie', 120000], ['series', 130000]]) {
                recent.push({ id: `${type}:${base + i}`, viewedAt: new Date(now - recent.length * 60000).toISOString() });
            }
        }
        localStorage.setItem('xtream-recent-items', JSON.stringify({ [playlistId]: recent }));
        localStorage.setItem('xtream-favorites', JSON.stringify({ [playlistId]: ['movie:120203', 'movie:120204', 'series:130203'] }));
    }, id);

    await open(page, `${source}/vod`);
    await openDetails(page, 'Movies', await focusFirstMatch(page, 'mat-card'));
    await open(page, `${source}/series`);
    await openDetails(page, 'Series', await focusFirstMatch(page, 'mat-card'));
    await open(page, '/workspace/dashboard');
    await openDetails(page, 'Home', await focusFirstMatch(page, 'a.rail__card-link', /Movie \d\d/));
    await open(page, '/workspace/global-recent');
    await page.locator('button, [role="tab"]').filter({ hasText: /^\s*(movie\s+)?Movies\s*$/ }).first().click();
    await page.waitForTimeout(800);
    await openDetails(page, 'Recently viewed', await focusFirstMatch(page, '.content-card__activation', /Movie \d\d/));
    await open(page, '/workspace/global-favorites');
    await page.locator('button, [role="tab"]').filter({ hasText: /^\s*(movie\s+)?Movies\s*$/ }).first().click();
    await page.waitForTimeout(800);
    await openDetails(page, 'Favorites', await focusFirstMatch(page, '.content-card__activation', /Movie \d\d/));
    // Search: the top bar's search box on the source's search page.
    await open(page, `${source}/search`);
    await page.locator('app-workspace-shell-header input[type="search"]').fill('Movie 07');
    await page.waitForTimeout(3000);
    await openDetails(page, 'Search', await focusFirstMatch(page, '.content-card__activation, mat-card, a[href]', /Film Group \d\d Movie 07/));

    // Episodes: OK plays inside the details page; Back closes the player and returns to the episode.
    await open(page, `${source}/series/1301/130101`);
    await page.waitForTimeout(2800);
    const episode = await focusFirstMatch(page, 'button[aria-label^="Play episode 2"]');
    if (!episode) check(false, 'Episodes: an episode is on screen');
    else {
        const detailsPath = new URL(page.url()).pathname;
        await page.keyboard.press('Enter');
        // Back once the episode's player is on screen (the slow provider can take a few seconds).
        await page.locator('app-portal-inline-player .player-shell').waitFor({ state: 'visible', timeout: 10000 }).catch(() => undefined);
        await page.waitForTimeout(500);
        await backTwice(page);
        // The focus never left the episode, so wait for the player to close before looking.
        await page.locator('app-portal-inline-player .player-shell').waitFor({ state: 'detached', timeout: 6000 }).catch(() => undefined);
        const back = await waitForFocus(page, 6000, IS_LABEL, episode);
        const player = await page.locator('app-portal-inline-player .player-shell').count();
        check(player === 0 && new URL(page.url()).pathname === detailsPath,
            `Episodes: Back closes the episode's player and stays on the series (${player ? 'player still open' : new URL(page.url()).pathname === detailsPath ? 'closed' : 'left the series'})`);
        check(back.ok, `Episodes: Back returns to "${episode}"` + (back.ok ? '' : ` (ended on "${back.label}")`));
    }

    // A live channel: OK plays it in fullscreen (tests/tv-fullscreen.mjs); Back stops it and the
    // focus is back on that very channel, never another one or a panel button.
    await open(page, `${source}/live`);
    const channel = await focusFirstMatch(page, 'mat-card', /Channel 0[2-9]/);
    if (!channel) check(false, 'Live TV: a channel is on screen');
    else {
        const nameOnly = channel.match(/Live Group \d\d Channel \d\d/)[0];
        await page.keyboard.press('Enter');
        await page.waitForTimeout(1200);
        await backTwice(page);
        const back = await waitForFocus(page, 5000, HAS_NAME, nameOnly);
        await page.waitForTimeout(1000);
        const still = await waitForFocus(page, 300, HAS_NAME, nameOnly);
        check(back.ok && still.ok, `Live TV: after OK and Back the focus is on "${nameOnly}"` + (still.ok ? '' : ` (ended on "${still.label}")`));
    }

    // Settings from the rail, and a dialog from the top bar: Back returns to the icon or button.
    await open(page, '/workspace/dashboard');
    await focusRail(page, -1);
    const settingsIcon = (await where(page)).label;
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/workspace\/settings/);
    await page.waitForTimeout(1200);
    await page.keyboard.press('F9');
    // The rail keeps its icons across pages: wait for Settings to close before looking at the focus.
    await page.waitForURL((url) => !url.pathname.startsWith('/workspace/settings'), { timeout: 6000 }).catch(() => undefined);
    await page.waitForTimeout(600);
    const fromSettings = await waitForFocus(page, 6000, IS_LABEL, settingsIcon);
    check(fromSettings.ok, `Settings: Back returns to the "${settingsIcon}" icon` + (fromSettings.ok ? '' : ` (ended on "${fromSettings.label}")`));
    await page.locator('app-workspace-shell-header [aria-label="Add playlist"]').focus();
    await page.waitForTimeout(200);
    await page.keyboard.press('Enter');
    const inDialog = await waitForFocus(page, 3000, "return !!a.closest('.cdk-overlay-container');");
    await page.keyboard.press('F9');
    const fromDialog = await waitForFocus(page, 3000, IS_LABEL, 'Add playlist');
    check(inDialog.ok && fromDialog.ok, 'Dialog: OK focuses the dialog and Back returns to "Add playlist"' +
        (inDialog.ok && fromDialog.ok ? '' : ` (in the dialog: ${inDialog.ok}, after Back: "${fromDialog.label}")`));
    await context.close();
}

// ------------------------------------------------------------------ long lists
// A large catalog (mock user `many`: 14 categories per type, long lists) and a long viewing
// history. Every scrolling screen is walked to its end and back with the remote only.

/** Focused element, its zone, its category/section, and whether anything is still scrolled past it. */
function stop(page, dir) {
    return page.evaluate((dir) => {
        const a = document.activeElement;
        if (!a || a === document.body) return { zone: 'none', label: '(nothing)', key: '(nothing)', visible: false, atEdge: true };
        const r = a.getBoundingClientRect();
        const label = (a.getAttribute('aria-label') || a.innerText || a.tagName).replace(/\s+/g, ' ').trim().slice(0, 60);
        // Category: the synthetic names carry it ("Film Group 03 Movie 07"); else the nearest section heading.
        const group = (label.match(/(Live|Film|Show) Group \d\d/) || [])[0] || null;
        // Section: the <section> holding the element (a dashboard rail, a settings section), named by its class.
        const box = a.closest('section');
        const section = box ? box.className.split(' ')[0] + ':' + [...box.parentElement.children].indexOf(box) : null;
        // Row: the cards a horizontal row scrolls (a dashboard rail's viewport).
        const row = a.closest('.rail__viewport, [class*="row"]');
        const rowKey = row ? [...document.querySelectorAll('.rail__viewport, [class*="row"]')].indexOf(row) : null;
        // Anything left to scroll towards `dir` in an ancestor (page included)?
        const vertical = dir === 'up' || dir === 'down';
        let atEdge = true;
        for (let n = a.parentElement; n; n = n.parentElement) {
            const s = n === document.body ? document.scrollingElement : n;
            const cs = getComputedStyle(n);
            const scrolls = s === document.scrollingElement || /(auto|scroll|overlay)/.test(vertical ? cs.overflowY : cs.overflowX);
            if (!scrolls) continue;
            const pos = vertical ? s.scrollTop : s.scrollLeft;
            const max = vertical ? s.scrollHeight - s.clientHeight : s.scrollWidth - s.clientWidth;
            if ((dir === 'up' || dir === 'left') ? pos > 1 : max - pos > 1) atEdge = false;
            if (n === document.body) break;
        }
        return {
            zone: a.closest('.app-rail') ? 'rail'
                : a.closest('.cdk-overlay-container') ? 'overlay'
                : a.closest('app-workspace-shell-header') ? 'header'
                : 'content',
            label,
            key: `${label}@${Math.round(r.left)},${Math.round(r.top)}`,
            group,
            section,
            rowKey,
            top: Math.round(r.top),
            atEdge,
            visible: (a.classList.contains('tv-focus') || !!a.closest('.tv-focus')) &&
                r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth,
        };
    }, dir);
}

/** After focus left the content from the marked element: is everything around it at its edge towards `dir`? */
function leftFromEdge(page, dir) {
    return page.evaluate((dir) => {
        const a = document.querySelector('[data-zones-test-last]');
        if (!a) return true;
        const vertical = dir === 'up' || dir === 'down';
        for (let n = a.parentElement; n; n = n.parentElement) {
            const s = n === document.body ? document.scrollingElement : n;
            const cs = getComputedStyle(n);
            if (s !== document.scrollingElement && !/(auto|scroll|overlay)/.test(vertical ? cs.overflowY : cs.overflowX)) continue;
            const pos = vertical ? s.scrollTop : s.scrollLeft;
            const max = vertical ? s.scrollHeight - s.clientHeight : s.scrollWidth - s.clientWidth;
            if ((dir === 'up' || dir === 'left') ? pos > 1 : max - pos > 1) return false;
            if (n === document.body) break;
        }
        return true;
    }, dir);
}

/**
 * Press `key` until focus leaves the content or stops moving. Returns the content stops, the
 * stop that left the content (or null) and the last content stop before it, with whether the
 * content was scrolled to its edge when focus left it (tv.js may scroll first in that same press).
 */
async function walk(page, key, max, sameRow = false) {
    const dir = KEY_DIR[key];
    const stops = [await stop(page, dir)];
    let still = 0;
    for (let i = 0; i < max; i++) {
        await page.evaluate(() => {
            document.querySelectorAll('[data-zones-test-last]').forEach((e) => e.removeAttribute('data-zones-test-last'));
            document.activeElement?.setAttribute('data-zones-test-last', '');
        });
        await page.keyboard.press(key);
        await page.waitForTimeout(140);
        const s = await stop(page, dir);
        if (s.zone !== 'content') {
            const edge = { ...stops[stops.length - 1], atEdge: await leftFromEdge(page, dir) };
            return { stops, left: s, edge };
        }
        if (sameRow && s.rowKey !== stops[0].rowKey) break;
        if (s.key === stops[stops.length - 1].key) {
            if (++still >= 3) break;
            continue;
        }
        still = 0;
        stops.push(s);
    }
    return { stops, left: null, edge: stops[stops.length - 1] };
}

function names(stops, field) {
    return [...new Set(stops.map((s) => s[field]).filter(Boolean))];
}

/**
 * Down to the end, then Up to the top bar: Up passes every category and section Down passed,
 * and leaves the content only from its first row (nothing above, scrolled or not drawn).
 */
async function upAndDown(page, name) {
    const down = await walk(page, 'ArrowDown', 160);
    check(!down.left, `${name}: Down stays in the content to its end` + (down.left ? ` (left to [${down.left.zone}] "${down.left.label}")` : ''));
    const hidden = down.stops.find((s) => !s.visible);
    const up = await walk(page, 'ArrowUp', 220);
    const hiddenUp = up.stops.find((s) => !s.visible);
    check(!hidden && !hiddenUp, `${name}: the focus is visible at every stop` + (hidden || hiddenUp ? ` (not on "${(hidden || hiddenUp).label}")` : ''));
    check(!!up.left && up.left.zone === 'header', `${name}: Up from the end reaches the top bar` + (up.left ? ` ([${up.left.zone}] "${up.left.label}")` : ' (never left the content)'));
    check(!up.left || up.edge.atEdge, `${name}: Up leaves the content only from its first row` +
        (up.left && !up.edge.atEdge ? ` (left from "${up.edge.label}" with content still scrolled above)` : ''));
    for (const field of ['group', 'section']) {
        const missed = names(down.stops, field).filter((g) => !names(up.stops, field).includes(g));
        const label = field === 'group' ? 'category' : 'section';
        check(missed.length === 0, `${name}: Up passes every ${label} Down passed (${names(down.stops, field).length})` +
            (missed.length ? ` — skipped: ${missed.slice(0, 6).join(', ')}${missed.length > 6 ? ', …' : ''}` : ''));
    }
    console.log(`    ${name}: ${down.stops.length} stops down, ${up.stops.length} up`);
}

/** Along a row: Right to its end (or 30 stops), then Left back to the rail without skipping items. */
async function acrossRow(page, name) {
    const right = await walk(page, 'ArrowRight', 30, true);
    check(!right.left, `${name}: Right stays in the content along the row` + (right.left ? ` (left to [${right.left.zone}] "${right.left.label}")` : ''));
    const left = await walk(page, 'ArrowLeft', 60);
    check(!!left.left && left.left.zone === 'rail', `${name}: Left from the row's end reaches the left bar` + (left.left ? ` ([${left.left.zone}] "${left.left.label}")` : ' (never left the content)'));
    check(!left.left || left.edge.atEdge, `${name}: Left leaves the content only from the row's first item` +
        (left.left && !left.edge.atEdge ? ` (left from "${left.edge.label}" with the row still scrolled)` : ''));
    const passed = new Set(left.stops.map((s) => s.label));
    const missed = right.stops.map((s) => s.label).filter((l) => !passed.has(l));
    check(missed.length === 0, `${name}: Left passes every item Right passed (${right.stops.length})` +
        (missed.length ? ` — skipped: ${missed.slice(0, 4).join(', ')}` : ''));
}

async function focusContent(page, selector) {
    const ok = await page.evaluate((selector) => {
        const el = [...document.querySelectorAll(selector)].find((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.top >= 0 && r.top < innerHeight && !e.closest('.app-rail, app-workspace-shell-header');
        });
        el?.focus();
        return !!el;
    }, selector);
    await page.waitForTimeout(150);
    return ok;
}

async function longLists(width, height) {
    console.log(`\n6. long lists (${width}×${height}): every scrolling screen, to the end and back, remote only`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    const page = await context.newPage();
    await open(page, '/workspace/sources');
    await page.getByRole('button', { name: 'Add Xtream', exact: true }).click();
    const dialog = page.locator('mat-dialog-container');
    await dialog.waitFor();
    for (const [name, value] of [['title', 'Large portal'], ['serverUrl', PROVIDER], ['username', 'many'], ['password', 'pass']]) {
        await dialog.locator(`input[formcontrolname="${name}"]`).fill(value);
    }
    await dialog.getByRole('button', { name: 'Add playlist', exact: true }).click();
    await page.waitForURL(/\/workspace\/xtreams\/[^/]+\//, { timeout: 20000 });
    const id = new URL(page.url()).pathname.split('/')[3];
    const source = `/workspace/xtreams/${id}`;
    // Load each catalog once, then a viewing history: Home and Recently viewed get long rows.
    for (const type of ['vod', 'series', 'live']) await open(page, `${source}/${type}`);
    await page.evaluate((playlistId) => {
        const now = Date.now();
        const items = [];
        for (let g = 0; g < 14; g++) {
            for (let i = 1; i <= 4; i++) {
                for (const [type, base] of [['movie', 120000], ['series', 130000], ['live', 110000]]) {
                    items.push({ id: `${type}:${base + g * 100 + i}`, viewedAt: new Date(now - items.length * 60000).toISOString() });
                }
            }
        }
        localStorage.setItem('xtream-recent-items', JSON.stringify({ [playlistId]: items }));
    }, id);

    const screens = [
        ['Home', '/workspace/dashboard', null, true],
        // Entered with Right from the rail: the app focuses the rail again after loading this page.
        ['Live TV categories', `${source}/live`, null, false],
        ['Live TV channels', `${source}/live`, 'mat-card', true],
        ['Movies', `${source}/vod`, 'mat-card', true],
        ['Series', `${source}/series`, 'mat-card', true],
        ['Episodes', `${source}/series/1301/130101`, 'button[aria-label^="Play episode"]', false],
        ['Recently added', `${source}/recently-added`, null, true],
        ['Recently viewed', '/workspace/global-recent', null, true],
        ['Settings', '/workspace/settings', null, false],
    ];
    for (const [name, path, selector, rows] of screens) {
        await open(page, path);
        await page.waitForTimeout(800);
        if (selector) {
            if (!(await focusContent(page, selector))) {
                check(false, `${name}: ${selector} is on screen`);
                continue;
            }
        } else {
            await focusRail(page, 0);
            const entered = await press(page, 'ArrowRight');
            if (entered.zone !== 'content') {
                check(false, `${name}: Right from the rail enters the content (${say(entered)})`);
                continue;
            }
        }
        const first = await stop(page, 'down');
        await upAndDown(page, name);
        if (rows) {
            await open(page, path);
            await page.waitForTimeout(800);
            if (selector) await focusContent(page, selector);
            else {
                await focusRail(page, 0);
                await press(page, 'ArrowRight');
            }
            await acrossRow(page, name);
        }
        await page.screenshot({ path: join(SHOTS, `${width}x${height}-long-${name.replace(/\W+/g, '-')}.png`) });
        if (!first.visible) check(false, `${name}: the first stop shows the focus ring`);
    }
    await context.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
