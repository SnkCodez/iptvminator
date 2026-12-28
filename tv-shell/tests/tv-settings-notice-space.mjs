#!/usr/bin/env node
/**
 * Room under the last Settings card for the floating update notice, at
 * 1280×720 and 960×540. The TV never shows that notice itself (no service
 * worker, no desktop updater), so the test puts one of the same size and
 * place (320×160, 20px from the bottom right) inside the real notice panel,
 * which measures whatever it holds:
 *
 *   every Settings page, scrolled to its end           the last button ends above the notice
 *   the notice removed                                  the room goes with it
 *
 * Usage: node tests/tv-settings-notice-space.mjs [--url http://127.0.0.1:43330]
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
const SECTIONS = ['general', 'appearance', 'playback', 'epg', 'about'];

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}

async function openSettings(page, section) {
    await page.goto(URL_ + '/workspace/settings/' + section, {
        waitUntil: 'networkidle',
    });
    await page.waitForFunction(
        () =>
            !!window.__tvShell &&
            !!document.querySelector('form[data-settings-saved]')
    );
    await page.waitForTimeout(800);
}

/**
 * Puts a notice like the real card inside the real panel. `withToast`: the
 * browser's notice instead, with a toast showing, so it rises above the
 * toast as the real one does (`--pwa-update-bottom-clearance`).
 */
function showNotice(page, withToast = false) {
    return page.evaluate(async (withToast) => {
        document
            .querySelectorAll('[data-test-id^="fake-"]')
            .forEach((el) => el.remove());
        const notice = document.createElement('section');
        notice.className = 'app-update-notification';
        notice.dataset.testId = 'fake-update-notice';
        Object.assign(notice.style, {
            position: 'fixed',
            right: '20px',
            bottom: 'var(--pwa-update-bottom-clearance, 20px)',
            width: '320px',
            height: '160px',
            zIndex: '1000',
            background: 'gray',
        });
        let holder = document.querySelector('app-update-notification-panel');
        if (withToast) {
            const pwa = document.createElement('app-pwa-update-notification');
            pwa.dataset.testId = 'fake-pwa-notice';
            holder.append(pwa);
            holder = pwa;
        }
        holder.append(notice);
        if (!withToast) return;
        // The notice shows first; a toast comes later and raises it.
        await new Promise((resolve) => setTimeout(resolve, 400));
        const toast = document.createElement('div');
        toast.className = 'mat-mdc-snack-bar-container';
        toast.dataset.testId = 'fake-toast';
        document.body.append(toast);
    }, withToast);
}

/** Scrolls the page to its end; where the last button and the notice are. */
function measure(page) {
    return page.evaluate(async () => {
        const scroller = document.querySelector('main.workspace-content');
        await new Promise((resolve) => setTimeout(resolve, 300));
        scroller.scrollTo({ top: scroller.scrollHeight });
        await new Promise((resolve) => setTimeout(resolve, 300));
        // The lowest control or card on the page.
        const last = [
            ...document.querySelectorAll(
                '.settings-content button, .settings-content a[href], .settings-content input, .settings-content .settings-card'
            ),
        ]
            .filter((el) => el.getBoundingClientRect().height > 0)
            .sort(
                (a, b) =>
                    a.getBoundingClientRect().bottom -
                    b.getBoundingClientRect().bottom
            )
            .at(-1);
        const notice = document.querySelector(
            '[data-test-id="fake-update-notice"]'
        );
        return {
            lastBottom: last ? Math.round(last.getBoundingClientRect().bottom) : null,
            lastName:
                last?.getAttribute('aria-label') ||
                last?.textContent?.trim().slice(0, 30) ||
                last?.className,
            noticeTop: notice
                ? Math.round(notice.getBoundingClientRect().top)
                : null,
            space: getComputedStyle(document.documentElement)
                .getPropertyValue('--app-floating-notice-space')
                .trim(),
        };
    });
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

    for (const section of SECTIONS) {
        await openSettings(page, section);
        // A page the TV does not have would be skipped silently: a failure.
        check(
            page.url().endsWith('/workspace/settings/' + section),
            `${section}: the page opens (${new URL(page.url()).pathname})`
        );
        for (const withToast of [false, true]) {
            await showNotice(page, withToast);
            const m = await measure(page);
            const which = withToast ? 'raised above a toast' : 'notice';
            check(
                m.lastBottom !== null && m.lastBottom <= m.noticeTop,
                `${section}, ${which}: the last control ("${m.lastName}") ends at ${m.lastBottom}, above the notice at ${m.noticeTop} (room ${m.space || 'none'})`
            );
        }
    }

    await page.evaluate(() =>
        document
            .querySelectorAll('[data-test-id^="fake-"]')
            .forEach((el) => el.remove())
    );
    const gone = await measure(page);
    check(gone.space === '', `the notice removed, the room goes (${gone.space || 'none'})`);
    await context.close();
}
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
