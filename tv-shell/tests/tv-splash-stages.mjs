#!/usr/bin/env node
/**
 * Start screen messages by stage (theme step C) on the TV, at 1280×720 and
 * 960×540. The stages follow real start-up events, recorded from the first
 * frame until the start screen goes away:
 *
 *   0  the page appears           «Powering on…» / «Encendiendo…», one cell
 *   1  the app code runs          «Reading the cartridge…», two cells
 *   2  Angular starts             «Loading your settings…», three cells
 *   then the app is ready         the start screen goes without a fade (it
 *                                 would hide the first cards longer): it is
 *                                 fully opaque on every frame until it goes,
 *                                 within two frames of the app's first content
 *
 *   language                      the one chosen in the app (its saved copy):
 *                                 Spanish for «es…», English for everything
 *                                 else and without a copy, like the app,
 *                                 whatever the device; also chosen through
 *                                 Settings, checking the copy is saved as the
 *                                 plain code (es, not "es")
 *   every message                 inside the box, not cut
 *   reduced motion                the same messages, nothing types or blinks
 *
 * Uses no provider: nothing here opens a playlist.
 *
 * Usage: node tests/tv-splash-stages.mjs [--url http://127.0.0.1:43330]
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
const LANGUAGE_COPY = 'iptvnator:preferred-language';

const TEXTS = {
    en: ['Powering on…', 'Reading the cartridge…', 'Loading your settings…'],
    es: ['Encendiendo…', 'Leyendo el cartucho…', 'Cargando tus ajustes…'],
};

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}

/**
 * Opens the app and records, from document start, what the start screen
 * shows at each stage: message, filled battery cells, whether the message
 * fits, whether anything animates; and whether it fades before it goes.
 * The watcher and the main.js delay are set once per context (a second start
 * in the same context reuses them, with the copy of the first start).
 */
const prepared = new WeakSet();
async function start(context, copy) {
    if (!prepared.has(context)) {
        prepared.add(context);
        await prepare(context, copy);
    }
    const page = await context.newPage();
    await page.goto(URL_ + '/', { waitUntil: 'commit' });
    await page.waitForFunction(() => window.__goneFrame !== undefined, null, {
        timeout: 30000,
    });
    const result = await page.evaluate(() => ({
        stages: window.__stages,
        faded: window.__faded,
        afterApp: window.__goneFrame - (window.__appFrame ?? -99),
    }));
    await page.close();
    return result;
}

async function prepare(context, copy) {
    await context.addInitScript(
        (c) => {
            if (c.copy !== undefined) {
                if (c.copy === null) localStorage.removeItem(c.key);
                else localStorage.setItem(c.key, c.copy);
            }
            const seen = [];
            window.__stages = seen;
            const read = (d) => {
                const msg = d.querySelector('#sp-msg');
                const cells = [...d.querySelectorAll('#sp-bat i')];
                const ink = getComputedStyle(d).color;
                const content = getComputedStyle(msg, '::before').content;
                return {
                    st: d.dataset.st ?? '0',
                    text: content.replace(/^"|"$/g, ''),
                    cells: cells.filter(
                        (c) => getComputedStyle(c).backgroundColor === ink
                    ).length,
                    fits: msg.scrollHeight <= msg.clientHeight + 1,
                    typing: msg.getAnimations().length,
                    at: performance.now(),
                };
            };
            const watch = () => {
                const d = document.getElementById('initial-splash');
                if (!d) return requestAnimationFrame(watch);
                seen.push(read(d));
                // Every frame until it goes: its opacity (no fade), and the
                // frames between the app's first content and its removal
                // (no delay either).
                const faded = [];
                window.__faded = faded;
                let frame = 0;
                const tick = () => {
                    frame += 1;
                    if (!d.isConnected) {
                        window.__goneFrame = frame;
                        return;
                    }
                    if (
                        window.__appFrame === undefined &&
                        document.querySelector('app-root')?.childElementCount
                    ) {
                        window.__appFrame = frame;
                    }
                    const o = Number(getComputedStyle(d).opacity);
                    if (o < 1) faded.push(o);
                    requestAnimationFrame(tick);
                };
                requestAnimationFrame(tick);
                new MutationObserver(() => {
                    if (d.isConnected) seen.push(read(d));
                }).observe(d, {
                    attributes: true,
                    attributeFilter: ['data-st'],
                });
            };
            requestAnimationFrame(watch);
        },
        { key: LANGUAGE_COPY, copy }
    );
    // The app code comes a little late, so stage 0 is on screen for a while
    // as on a slow device (main-<hash>.js in production, main.js otherwise).
    await context.route(/\/main(-[^/]*)?\.js$/, async (route) => {
        await new Promise((r) => setTimeout(r, 400));
        await route.continue();
    });
}

/**
 * Chooses the language in Settings, as a user would, and returns its copy
 * exactly as the app saved it (the start screen reads that raw value).
 */
async function chooseLanguage(context, code) {
    const page = await context.newPage();
    await page.goto(URL_ + '/workspace/settings/general');
    await page.locator('[data-test-id="select-language"]').click();
    await page.locator(`mat-option[data-test-id="${code}"]`).click();
    await page.waitForFunction(
        (c) =>
            document.documentElement.lang === c.code &&
            // Written in any form ("es" too): the check below tells which.
            (localStorage.getItem(c.key) ?? '').includes(c.code),
        { code, key: LANGUAGE_COPY },
        { timeout: 10000 }
    );
    const raw = await page.evaluate(
        (k) => localStorage.getItem(k),
        LANGUAGE_COPY
    );
    await page.close();
    return raw;
}

function checkRun(label, run, lang, calm) {
    const want = TEXTS[lang];
    const order = run.stages.map((s) => s.st).join(',');
    check(order === '0,1,2', `${label}: stages in order (${order})`);
    run.stages.forEach((s, i) => {
        check(
            s.text === want[i],
            `${label}: stage ${s.st} says «${s.text}» (${lang})`
        );
        check(
            s.cells === i + 1,
            `${label}: stage ${s.st}, ${s.cells} battery cell(s)`
        );
        check(s.fits, `${label}: stage ${s.st}, the message fits the box`);
    });
    // No fade: it would keep the first cards hidden longer.
    check(
        run.faded.length === 0,
        `${label}: the start screen goes without a fade (opacity below 1 on ${run.faded.length} frame(s))`
    );
    check(
        run.afterApp >= 0 && run.afterApp <= 2,
        `${label}: it goes within two frames of the app's first content (${run.afterApp > 99 ? 'app content never seen' : run.afterApp})`
    );
    if (calm) {
        check(
            run.stages.every((s) => s.typing === 0),
            `${label}: nothing types under reduced motion`
        );
    } else {
        check(
            run.stages.slice(1).every((s) => s.typing > 0),
            `${label}: each new message types itself in`
        );
    }
}

const browser = await chromium.launch();
for (const [width, height] of [
    [1280, 720],
    [960, 540],
]) {
    console.log(`\n######## ${width}×${height}`);
    const runs = [
        ['English device, nothing saved', 'en-US', null, 'en'],
        [
            'Spanish device, nothing saved: English like the app',
            'es-ES',
            null,
            'en',
        ],
        ['Spanish chosen in the app', 'en-US', 'es', 'es'],
        ['English chosen on a Spanish device', 'es-ES', 'en', 'en'],
        ['Portuguese chosen: English on purpose', 'es-ES', 'pt-BR', 'en'],
    ];
    for (const [label, locale, copy, lang] of runs) {
        const context = await browser.newContext({
            viewport: { width, height },
            locale,
            hasTouch: false,
        });
        await context.addInitScript(() => {
            window.TvShell = { postMessage: () => undefined };
            window.iptvnatorAndroidPlaybackEnabled = false;
        });
        checkRun(label, await start(context, copy), lang, false);
        await context.close();
    }
    // The same through Settings: the saved copy is the plain code (es, not
    // "es"), and the next start speaks the chosen language. On the Spanish
    // device the app goes to Spanish first, then back to English.
    for (const [device, locale, codes] of [
        ['English device', 'en-US', ['es']],
        ['Spanish device', 'es-ES', ['es', 'en']],
    ]) {
        const context = await browser.newContext({
            viewport: { width, height },
            locale,
            hasTouch: false,
        });
        await context.addInitScript(() => {
            window.TvShell = { postMessage: () => undefined };
            window.iptvnatorAndroidPlaybackEnabled = false;
        });
        for (const code of codes) {
            const label = `${device}, «${code}» chosen in Settings`;
            const raw = await chooseLanguage(context, code);
            check(
                raw === code,
                `${label}: the app saved «${raw}» (want «${code}»)`
            );
            checkRun(label, await start(context, undefined), code, false);
        }
        await context.close();
    }
    const calm = await browser.newContext({
        viewport: { width, height },
        locale: 'es-ES',
        reducedMotion: 'reduce',
    });
    await calm.addInitScript(() => {
        window.TvShell = { postMessage: () => undefined };
        window.iptvnatorAndroidPlaybackEnabled = false;
    });
    checkRun('reduced motion', await start(calm, 'es'), 'es', true);
    await calm.close();
}
await browser.close();
process.exit(failures ? 1 : 0);
