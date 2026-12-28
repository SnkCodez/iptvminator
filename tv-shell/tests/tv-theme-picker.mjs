#!/usr/bin/env node
/**
 * Theme step B on the TV, with the remote, at 1280×720 and 960×540:
 *
 *   Settings › Appearance, arrows to Blaugrana, OK    the theme applies (body data-app-theme),
 *                                                     the option stays on screen, its focus ring
 *                                                     is the theme's yellow, the description shows
 *                                                     under the picker and the accent row hides;
 *                                                     no notice takes the focus
 *   reload                                            Blaugrana is still applied (saved by itself)
 *   arrows to Pocket, OK                              the light preset applies with its dark ring;
 *                                                     no description, still no accent row
 *   arrows to Dark, OK                                the accent row comes back
 *
 * Usage: node tests/tv-theme-picker.mjs [--url http://127.0.0.1:43330]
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

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}

const key = async (page, name, wait = 350) => {
    await page.keyboard.press(name);
    await page.waitForTimeout(wait);
};

/** What the remote is on, and what the theme shows. */
function look(page) {
    return page.evaluate(() => {
        const a = document.activeElement;
        const r = a?.getBoundingClientRect();
        const style = a ? getComputedStyle(a) : null;
        const description = document.querySelector(
            '[data-test-id="theme-description"]'
        );
        const picker = document.querySelector('[data-test-id="select-theme"]');
        return {
            focus: a?.getAttribute('data-test-id') ?? '',
            inPicker: !!picker && picker.contains(a),
            onScreen:
                !!r &&
                r.width > 0 &&
                r.top >= 0 &&
                r.left >= 0 &&
                r.bottom <= innerHeight &&
                r.right <= innerWidth,
            ring: style ? `${style.outlineStyle} ${style.outlineColor}` : '',
            theme: document.body.dataset.appTheme ?? '',
            dark: document.body.classList.contains('dark-theme'),
            description: description ? description.textContent.trim() : null,
            descriptionBelow:
                !!description &&
                !!picker &&
                description.getBoundingClientRect().top >=
                    picker.getBoundingClientRect().bottom - 1,
            accentRow: !!document.querySelector(
                '[data-setting-id="theme-accent"]'
            ),
            notice: !!document.querySelector('.mat-mdc-snack-bar-container'),
        };
    });
}

/**
 * Arrows (as the remote sends them, moving by position on the grid) towards
 * `target`: up or down to its row, then left or right. Then OK.
 */
async function choose(page, target) {
    for (let i = 0; i < 16; i += 1) {
        const step = await page.evaluate((target) => {
            const a = document.activeElement;
            const t = document.querySelector(
                `[data-test-id="select-theme"] [data-test-id="${target}"]`
            );
            if (!a || !t) return 'lost';
            if (a === t) return 'here';
            const from = a.getBoundingClientRect();
            const to = t.getBoundingClientRect();
            if (to.top >= from.bottom) return 'ArrowDown';
            if (to.bottom <= from.top) return 'ArrowUp';
            return to.left > from.left ? 'ArrowRight' : 'ArrowLeft';
        }, target);
        if (step === 'here') {
            await key(page, 'Enter', 700);
            return true;
        }
        if (step === 'lost' || !(await look(page)).inPicker) return false;
        await key(page, step);
    }
    return false;
}

/** Opens (or reopens) Settings › Appearance and waits for the picker. */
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
        window.TvShell = { postMessage: () => {} };
        window.iptvnatorAndroidPlaybackEnabled = false;
    });
    const page = await context.newPage();
    await openAppearance(page);
    await page
        .locator('[data-test-id="select-theme"] [data-test-id="DARK_THEME"]')
        .focus();
    await page.waitForTimeout(300);

    check(
        await choose(page, 'BLAUGRANA_THEME'),
        'the arrows reach Blaugrana in the theme picker'
    );
    let s = await look(page);
    check(
        s.theme === 'blaugrana' && s.dark,
        `OK applies Blaugrana (theme "${s.theme}", dark ${s.dark})`
    );
    check(
        s.focus === 'BLAUGRANA_THEME' && s.onScreen,
        `the focused option stays on screen (${s.focus}, on screen ${s.onScreen})`
    );
    check(
        s.ring === 'solid rgb(237, 187, 0)',
        `its focus ring is the theme's yellow (${s.ring})`
    );
    check(
        s.description === 'Honoring the best club in the world.' &&
            s.descriptionBelow,
        `the description shows under the picker ("${s.description}", below ${s.descriptionBelow})`
    );
    check(!s.accentRow, 'the chosen-accent row is hidden');
    check(
        !s.notice && s.focus === 'BLAUGRANA_THEME',
        `no notice shows and the focus stays on the option (notice ${s.notice}, focus ${s.focus})`
    );

    // Settings save themselves: the theme chosen with OK is still there
    // after a reload, without a Save button. The write is asynchronous:
    // wait until the form says everything is written.
    await page.waitForFunction(
        () =>
            document
                .querySelector('form[data-settings-saved]')
                ?.getAttribute('data-settings-saved') === 'true'
    );
    await openAppearance(page);
    s = await look(page);
    check(
        s.theme === 'blaugrana',
        `after a reload Blaugrana is still applied (theme "${s.theme}")`
    );
    await page
        .locator(
            '[data-test-id="select-theme"] [data-test-id="BLAUGRANA_THEME"]'
        )
        .focus();
    await page.waitForTimeout(300);

    check(await choose(page, 'POCKET_THEME'), 'the arrows reach Pocket');
    s = await look(page);
    check(
        s.theme === 'pocket' && !s.dark,
        `OK applies Pocket (theme "${s.theme}", dark ${s.dark})`
    );
    check(
        s.ring === 'solid rgb(27, 22, 51)',
        `its focus ring is the theme's dark ink (${s.ring})`
    );
    check(
        s.description === null && !s.accentRow,
        `no description and no accent row (${s.description}, ${s.accentRow})`
    );

    check(await choose(page, 'DARK_THEME'), 'the arrows reach Dark');
    s = await look(page);
    check(
        s.theme === 'dark' && s.accentRow && s.description === null,
        `OK applies Dark and the accent row is back (theme "${s.theme}", accent row ${s.accentRow})`
    );
    await context.close();
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
