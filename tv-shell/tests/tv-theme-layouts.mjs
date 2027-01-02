#!/usr/bin/env node
/**
 * Theme layout profiles on the TV, at 1280×720 and 960×540:
 *
 *   Dark (default)           body[data-app-layout="default"], rounded content frame (16px),
 *                            normal UI font on headings, default rail width (60px)
 *   Pocket / Dungeon (pixel) body[data-app-layout="pixel"], square corners (0px),
 *                            thick opaque borders (2px), hard displaced shadow,
 *                            VT323 pixel font on titles, D-pad focus visible on screen
 *   Neon (modern)            body[data-app-layout="modern"], generous radii (20px content),
 *                            wider rail (64px), zero backdrop-filter on rail chevrons,
 *                            hero controls and dialog backdrops, D-pad focus visible
 *   main.workspace-content   never carries border-radius or clip-path (compositing contract)
 *   mock provider            never more than one open live stream at once
 *
 * Usage: node tests/tv-theme-layouts.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
    await page.waitForFunction(
        () => !!window.__tvShell && !!document.querySelector('.app-rail a[href]')
    );
    await page.waitForTimeout(1000);
}

async function addXtream(page) {
    await open(page, '/workspace/sources');
    await page.getByRole('button', { name: 'Add Xtream', exact: true }).click();
    const dialog = page.locator('mat-dialog-container');
    await dialog.waitFor();
    for (const [name, value] of [
        ['title', 'Synthetic portal'],
        ['serverUrl', PROVIDER],
        ['username', 'user'],
        ['password', 'pass'],
    ]) {
        await dialog.locator(`input[formcontrolname="${name}"]`).fill(value);
    }
    await dialog.getByRole('button', { name: 'Add playlist', exact: true }).click();
    await page.waitForURL(/\/workspace\/xtreams\/[^/]+\//, { timeout: 20000 });
}

async function setTheme(page, theme) {
    await open(page, '/workspace/settings/appearance');
    const option = page.locator(
        `[data-test-id="select-theme"] [data-test-id="${theme}"]`
    );
    await option.waitFor({ state: 'visible', timeout: 15000 });
    const already = (await option.getAttribute('aria-checked')) === 'true';
    await option.click();
    if (!already) {
        await page.evaluate(
            () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
        );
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

async function inspectDashboard(page) {
    await open(page, '/workspace/dashboard');
    await page.locator('.rail__art').locator('visible=true').first().waitFor({
        timeout: 20000,
    });
    // Move D-pad into content to confirm focus ring stays visible and unclipped.
    await page.evaluate(() => {
        const link = document.querySelector('.app-rail a[href]');
        link?.focus();
    });
    await page.waitForTimeout(150);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(250);

    return page.evaluate(() => {
        const frame = document.querySelector('.workspace-content-frame');
        const scroller = document.querySelector('main.workspace-content');
        const rail = document.querySelector('.app-rail');
        const title = document.querySelector('.rail__title');
        const tile = [...document.querySelectorAll('.rail__art')].find(
            (el) => el.getBoundingClientRect().width > 0
        );
        const chev = document.querySelector('.rail__chev');
        const heroControls = document.querySelector('.hero__controls');
        const active = document.activeElement;
        const ar = active ? active.getBoundingClientRect() : null;
        return {
            theme: document.body.dataset.appTheme ?? '',
            layout: document.body.dataset.appLayout ?? '',
            frameRadius: frame ? getComputedStyle(frame).borderTopLeftRadius : '',
            scrollerRadius: scroller ? getComputedStyle(scroller).borderTopLeftRadius : '',
            scrollerClip: scroller ? getComputedStyle(scroller).clipPath : '',
            railWidth: rail ? Math.round(rail.getBoundingClientRect().width) : 0,
            titleFont: title ? getComputedStyle(title).fontFamily : '',
            tileRadius: tile ? getComputedStyle(tile).borderTopLeftRadius : '',
            tileBorderWidth: tile ? getComputedStyle(tile).borderTopWidth : '',
            tileShadow: tile ? getComputedStyle(tile).boxShadow : '',
            chevBlur: chev ? getComputedStyle(chev).backdropFilter : 'missing',
            heroBlur: heroControls
                ? getComputedStyle(heroControls).backdropFilter
                : 'absent',
            focusVisible:
                !!active &&
                active !== document.body &&
                (active.classList.contains('tv-focus') ||
                    !!active.closest('.tv-focus')) &&
                !!ar &&
                ar.width > 0 &&
                ar.top >= 0 &&
                ar.left >= 0 &&
                ar.bottom <= innerHeight &&
                ar.right <= innerWidth,
        };
    });
}

async function inspectDialogBackdrop(page) {
    // Open the command palette modal directly from the dashboard header.
    await page.locator('.command-trigger').first().click();
    const backdrop = page.locator('.cdk-overlay-dark-backdrop').first();
    await backdrop.waitFor({ state: 'visible', timeout: 10000 });
    const blur = await backdrop.evaluate(
        (el) => getComputedStyle(el).backdropFilter
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    return blur;
}

const browser = await chromium.launch();
try {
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
        await addXtream(page);
        await streams();

        // 1. Default (Dark)
        await setTheme(page, 'DARK_THEME');
        const dark = await inspectDashboard(page);
        const darkDialogBlur = await inspectDialogBackdrop(page);
        check(
            dark.layout === 'default' &&
                dark.frameRadius === '16px' &&
                dark.railWidth === 60,
            `Dark uses default layout, 16px frame and 60px rail (${dark.layout}, ${dark.frameRadius}, ${dark.railWidth}px)`
        );
        check(
            /blur\(/i.test(darkDialogBlur),
            `Dark keeps backdrop blur on modal dialogs (${darkDialogBlur})`
        );
        check(
            dark.scrollerRadius === '0px' && dark.scrollerClip === 'none',
            `Dark keeps workspace-content unclipped (${dark.scrollerRadius}, ${dark.scrollerClip})`
        );
        check(
            !/VT323/i.test(dark.titleFont),
            `Dark keeps standard UI font on titles (${dark.titleFont})`
        );
        check(dark.focusVisible, 'Dark keeps D-pad focus visible in dashboard');

        // 2. Pixel (Pocket — light, Dungeon — dark)
        for (const [themeId, label, expectShadow] of [
            ['POCKET_THEME', 'Pocket', true],
            ['DUNGEON_THEME', 'Dungeon', false],
        ]) {
            await setTheme(page, themeId);
            const px = await inspectDashboard(page);
            check(
                px.layout === 'pixel' &&
                    px.frameRadius === '0px' &&
                    px.tileRadius === '0px',
                `${label} applies pixel square geometry (layout "${px.layout}", frame ${px.frameRadius}, tile ${px.tileRadius})`
            );
            check(
                px.tileBorderWidth === '2px' &&
                    (!expectShadow || px.tileShadow.includes('4px 4px 0px')),
                `${label} draws thick 2px border and hard shadow (${px.tileBorderWidth}, ${px.tileShadow})`
            );
            check(
                /VT323/i.test(px.titleFont),
                `${label} applies VT323 pixel font to titles (${px.titleFont})`
            );
            check(
                px.scrollerRadius === '0px' && px.scrollerClip === 'none',
                `${label} keeps workspace-content unclipped (${px.scrollerRadius}, ${px.scrollerClip})`
            );
            check(
                px.focusVisible,
                `${label} keeps D-pad focus visible in dashboard`
            );
        }

        // 3. Modern (Neon — dark theme, zero backdrop-filter)
        await setTheme(page, 'NEON_THEME');
        const neon = await inspectDashboard(page);
        const neonDialogBlur = await inspectDialogBackdrop(page);
        check(
            neon.layout === 'modern' &&
                neon.frameRadius === '20px' &&
                neon.railWidth === 64,
            `Neon applies modern layout (layout "${neon.layout}", frame ${neon.frameRadius}, rail ${neon.railWidth}px)`
        );
        check(
            !/VT323/i.test(neon.titleFont),
            `Neon keeps clean UI font on titles (${neon.titleFont})`
        );
        check(
            neon.chevBlur === 'none' &&
                (neon.heroBlur === 'none' || neon.heroBlur === 'absent') &&
                neonDialogBlur === 'none',
            `Neon disables backdrop-filter on chevrons, hero and dialogs (chev=${neon.chevBlur}, hero=${neon.heroBlur}, dialog=${neonDialogBlur})`
        );
        check(
            neon.scrollerRadius === '0px' && neon.scrollerClip === 'none',
            `Neon keeps workspace-content unclipped (${neon.scrollerRadius}, ${neon.scrollerClip})`
        );
        check(neon.focusVisible, 'Neon keeps D-pad focus visible in dashboard');

        await streams();
        await context.close();
    }
} finally {
    await browser.close();
}
await streams();
check(
    maxLive <= 1,
    `never more than one provider connection at once (max ${maxLive})`
);
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
