#!/usr/bin/env node
/**
 * Start screen «Aventura de bolsillo» (theme step C) on the TV, at 1280×720
 * and 960×540. The app bundle (main-*.js) is held back so the start screen
 * stays up while it is checked, then released:
 *
 *   first start, nothing saved     the night scene (splash-night.svg), the
 *                                  title in Press Start 2P, the texts in VT323,
 *                                  the dialog box with its battery; every text
 *                                  inside the screen with room to the edges
 *                                  and nothing cut
 *   data-splash="day"              the day scene (splash-day.svg)
 *   other scripts                  synthetic lines in pl, hu, tr (VT323
 *                                  latin-ext), ru, el (Inter), ar, ja, zh, ko
 *                                  (system font): no missing glyph, inside
 *                                  the box; a too-long one is clipped there
 *   reduced motion                 no animation on the page nor in the scene,
 *                                  also as the page's background image
 *   bundle released                the start screen goes away as today and the
 *                                  app renders
 *
 * The ar, ja, zh and ko lines need system fonts for those scripts (Windows
 * has them; a bare Linux image may not). A missing glyph is detected when it
 * draws like an unassigned code point; a fallback font's own box may not.
 *
 * Usage: node tests/tv-splash.mjs [--url http://127.0.0.1:43330] [--shots <dir>]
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
const SHOTS = opt('--shots', '');
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

/** Room every text keeps to the edges of the screen, in CSS pixels. */
const EDGE = 8;

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}

/** Opens the app with the bundle held; returns the page and its release. */
async function openHeld(context) {
    let release;
    const held = new Promise((resolve) => (release = resolve));
    // main-<hash>.js in a production build, main.js in a development one.
    await context.route(/\/main(-[^/]*)?\.js$/, async (route) => {
        await held;
        await route.continue();
    });
    const page = await context.newPage();
    // A held module script also holds DOMContentLoaded: wait for the markup.
    await page.goto(URL_ + '/', { waitUntil: 'commit' });
    await page.waitForSelector('#initial-splash');
    await page.evaluate(() => document.fonts.ready);
    return { page, release };
}

/** What the start screen shows while the bundle is held. */
function look(page) {
    return page.evaluate((edge) => {
        const splash = document.getElementById('initial-splash');
        const byId = (id) => document.getElementById(id);
        const loaded = (family) =>
            [...document.fonts].some(
                (f) =>
                    f.family.replace(/"/g, '') === family &&
                    f.status === 'loaded'
            );
        const texts = ['sp-title', 'sp-sub', 'sp-power', 'sp-copy', 'sp-msg'];
        const badText = [];
        for (const id of texts) {
            const el = byId(id);
            if (!el) {
                badText.push(`${id}: missing`);
                continue;
            }
            // The text itself, not its box (a centred title spans the width).
            const range = document.createRange();
            range.selectNodeContents(el);
            const r = el.textContent.trim()
                ? range.getBoundingClientRect()
                : el.getBoundingClientRect();
            const inside =
                r.width > 0 &&
                r.left >= edge &&
                r.top >= edge &&
                r.right <= innerWidth - edge &&
                r.bottom <= innerHeight - edge;
            const cut = el.scrollWidth > el.clientWidth + 1;
            const size = parseFloat(getComputedStyle(el).fontSize);
            if (!inside || cut || size < 11) {
                badText.push(
                    `${id}: ${Math.round(r.left)},${Math.round(r.top)} → ` +
                        `${Math.round(r.right)},${Math.round(r.bottom)} ` +
                        `cut=${cut} size=${size}`
                );
            }
        }
        const title = byId('sp-title');
        const box = byId('sp-box');
        const msg = byId('sp-msg');
        return {
            splash: !!splash,
            background: splash ? getComputedStyle(splash).backgroundImage : '',
            title: title ? title.getAttribute('aria-label') : '',
            titleFont: title ? getComputedStyle(title).fontFamily : '',
            textFont: msg ? getComputedStyle(msg).fontFamily : '',
            pixelLoaded: loaded('Press Start 2P'),
            textLoaded: loaded('VT323'),
            box: !!box && box.getBoundingClientRect().width > 0,
            battery: !!byId('sp-bat'),
            msgInBox: !!box && !!msg && box.contains(msg),
            badText,
            animations: splash
                ? splash.getAnimations({ subtree: true }).length
                : -1,
        };
    }, EDGE);
}

/**
 * Sample lines (synthetic, not the app's messages) for each kind of script:
 * latin-ext (pl, hu, tr), Cyrillic, Greek, Arabic and CJK.
 */
const SCRIPTS = {
    pl: 'Wczytuję ustawienia… źdźbło łąka',
    hu: 'Beállítások betöltése… ő ű',
    tr: 'Ayarlar yükleniyor… ğ ş İ ı',
    ru: 'Загружаем настройки…',
    el: 'Φόρτωση ρυθμίσεων…',
    ar: 'جارٍ تحميل الإعدادات…',
    ja: '設定を読み込んでいます…',
    zh: '正在加载设置…',
    ko: '설정을 불러오는 중…',
};

/**
 * Puts `text` in the message line and reports characters drawn as a missing
 * glyph (the same pixels as an unassigned code point, or nothing at all) and
 * whether the line is cut.
 */
function tryScript(page, text) {
    return page.evaluate(async (text) => {
        const msg = document.getElementById('sp-msg');
        // The stage message is drawn by CSS (::before); the sample replaces it.
        msg.style.setProperty('--m', 'none');
        msg.textContent = text;
        const style = getComputedStyle(msg);
        const font = `64px ${style.fontFamily}`;
        await document.fonts.load(font, text);
        await document.fonts.ready;
        const canvas = document.createElement('canvas');
        canvas.width = 96;
        canvas.height = 96;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const draw = (ch) => {
            ctx.clearRect(0, 0, 96, 96);
            ctx.font = font;
            ctx.fillStyle = '#000';
            ctx.fillText(ch, 8, 72);
            return ctx.getImageData(0, 0, 96, 96).data.join(',');
        };
        const blank = draw(' ');
        const missing = draw(String.fromCodePoint(0x0378));
        const bad = [];
        for (const ch of new Set([...text.replace(/\s/g, '')])) {
            const pixels = draw(ch);
            if (pixels === missing || pixels === blank) bad.push(ch);
        }
        // Inside the box's frame, not only inside the line's own box, which
        // grows with its text: past the border, and past the purple ring the
        // inset shadows draw inside it (0.625em of the box) or the padding,
        // whichever reaches further in.
        const box = document.getElementById('sp-box');
        const boxStyle = getComputedStyle(box);
        const frame = box.getBoundingClientRect();
        const ring = parseFloat(boxStyle.fontSize) * 0.625;
        const inset = (side) =>
            parseFloat(boxStyle[`border${side}Width`]) +
            Math.max(ring, parseFloat(boxStyle[`padding${side}`]));
        const inFrame = (r) =>
            r.left >= frame.left + inset('Left') - 0.5 &&
            r.right <= frame.right - inset('Right') + 0.5 &&
            r.top >= frame.top + inset('Top') - 0.5 &&
            r.bottom <= frame.bottom - inset('Bottom') + 0.5;
        const range = document.createRange();
        range.selectNodeContents(msg);
        const t = range.getBoundingClientRect();
        const lineHeight = parseFloat(style.lineHeight);
        const cut =
            !inFrame(t) ||
            msg.scrollWidth > msg.clientWidth + 1 ||
            msg.scrollHeight > msg.clientHeight + 1;
        const lines = Math.round(t.height / lineHeight);
        const lineInside = inFrame(msg.getBoundingClientRect());
        const shownLines = Math.round(msg.clientHeight / lineHeight);
        // latin-ext must come from VT323's own latin-ext file, not a fallback.
        const extLoaded = [...document.fonts].some(
            (f) =>
                f.family.replace(/"/g, '') === 'VT323' &&
                /U[+]0*100-/i.test(f.unicodeRange) &&
                f.status === 'loaded'
        );
        return { bad, cut, lines, extLoaded, lineInside, shownLines };
    }, text);
}

/**
 * Six frames of the start screen, 120 ms apart (the hop steps every 250 ms, a
 * star blinks every 500 ms): true when any two differ, so the scene moves.
 */
async function moves(page) {
    const splash = page.locator('#initial-splash');
    const first = await splash.screenshot();
    for (let i = 0; i < 5; i += 1) {
        await page.waitForTimeout(120);
        if (Buffer.compare(first, await splash.screenshot()) !== 0) return true;
    }
    return false;
}

/** Number of running animations inside the scene SVG, opened on its own. */
async function sceneAnimations(context, file) {
    const url = `${URL_}/assets/splash/${file}`;
    // A missing file falls back to index.html (whose bundle may be held).
    const head = await context.request.get(url);
    const type = head.headers()['content-type'] ?? '';
    if (!head.ok() || !type.includes('svg'))
        return { ok: false, type, count: -1 };
    const page = await context.newPage();
    const res = await page.goto(url);
    const ok = !!res && res.ok();
    await page.waitForTimeout(200);
    const count = ok
        ? await page.evaluate(() => document.getAnimations().length)
        : -1;
    await page.close();
    return { ok, type, count };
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
        window.TvShell = { postMessage: () => undefined };
        window.iptvnatorAndroidPlaybackEnabled = false;
    });
    const { page, release } = await openHeld(context);
    // The title drop and the walk-in end within about two seconds.
    await page.waitForTimeout(2200);
    if (!(await page.locator('#initial-splash').count())) {
        console.log(
            '  ✗ the start screen left before the bundle was released: is main*.js served?'
        );
        await browser.close();
        process.exit(1);
    }
    // Control for the reduced-motion frames below: here the scene moves. The
    // page's own blinks (POWER light, ▼) are paused, so only the SVG counts.
    const pause = await page.addStyleTag({
        content: '#initial-splash *{animation-play-state:paused!important}',
    });
    check(await moves(page), 'night scene moves (control for reduced motion)');
    await pause.evaluate((tag) => tag.remove());
    const night = await look(page);
    check(night.splash, 'start screen is up while the bundle loads');
    check(
        night.background.includes('splash-night.svg'),
        `first start shows the night scene (${night.background.slice(0, 80)})`
    );
    check(night.title === 'IPTVminator', `title "${night.title}"`);
    check(
        night.titleFont.startsWith('"Press Start 2P"') && night.pixelLoaded,
        `title in Press Start 2P, loaded from the app (${night.titleFont})`
    );
    check(
        night.textFont.startsWith('VT323') && night.textLoaded,
        `texts in VT323, loaded from the app (${night.textFont})`
    );
    check(
        night.box && night.battery && night.msgInBox,
        'dialog box with its battery and message line'
    );
    check(
        night.badText.length === 0,
        `every text inside the screen, ${EDGE}px from the edges, not cut, ≥ 11px` +
            (night.badText.length ? ` — ${night.badText.join('; ')}` : '')
    );
    if (SHOTS) {
        await page.screenshot({
            path: path.join(SHOTS, `splash-noche-${width}x${height}.png`),
        });
    }

    await page.evaluate(() => {
        document.documentElement.dataset.splash = 'day';
    });
    // The new scene starts its walk-in again.
    await page.waitForTimeout(SHOTS ? 2000 : 300);
    const day = await look(page);
    check(
        day.background.includes('splash-day.svg'),
        `data-splash="day" shows the day scene (${day.background.slice(0, 80)})`
    );
    check(
        day.badText.length === 0,
        'day: every text inside the screen and not cut' +
            (day.badText.length ? ` — ${day.badText.join('; ')}` : '')
    );
    if (SHOTS) {
        await page.screenshot({
            path: path.join(SHOTS, `splash-dia-${width}x${height}.png`),
        });
    }

    for (const [lang, text] of Object.entries(SCRIPTS)) {
        const result = await tryScript(page, text);
        check(
            result.bad.length === 0 && !result.cut,
            `${lang}: every letter drawn, inside the box (${result.lines} line(s))` +
                (result.bad.length ? ` — missing: ${result.bad.join(' ')}` : '')
        );
        if (lang === 'pl') {
            check(result.extLoaded, 'pl: VT323 latin-ext loaded from the app');
        }
        if (SHOTS && ['pl', 'ru', 'ar', 'ja'].includes(lang)) {
            await page.screenshot({
                path: path.join(SHOTS, `idioma-${lang}-${width}x${height}.png`),
            });
        }
    }
    // A message longer than the box holds is clipped by its line, which
    // itself stays inside the box's frame: nothing is drawn outside the box.
    const long = await tryScript(page, Object.values(SCRIPTS).join(' '));
    check(
        long.lineInside && long.shownLines <= 2,
        `a too-long message is clipped inside the box (${long.shownLines} line(s) shown)`
    );
    await page.evaluate(() => {
        const msg = document.getElementById('sp-msg');
        msg.textContent = '';
        msg.style.removeProperty('--m');
    });

    for (const file of ['splash-night.svg', 'splash-day.svg']) {
        const scene = await sceneAnimations(context, file);
        check(
            scene.ok && scene.type.includes('svg') && scene.count > 0,
            `${file} is served as SVG and animates (${scene.type}, ${scene.count})`
        );
    }

    release();
    await page.waitForFunction(
        () => !document.getElementById('initial-splash'),
        null,
        { timeout: 30000 }
    );
    const app = await page.evaluate(
        () => (document.querySelector('app-root')?.childElementCount ?? 0) > 0
    );
    check(
        app,
        'bundle released: the start screen goes away and the app renders'
    );
    await context.close();

    console.log('  — reduced motion');
    const calm = await browser.newContext({
        viewport: { width, height },
        reducedMotion: 'reduce',
    });
    const held = await openHeld(calm);
    await held.page.waitForTimeout(500);
    const still = await look(held.page);
    check(
        still.splash && still.animations === 0,
        `no animation on the start screen (${still.animations})`
    );
    // The scene as the page's background image: it is asked for as #s (an SVG
    // background does not see the page's media query) and its frames match.
    check(
        still.background.includes('splash-night.svg#s'),
        `reduced motion asks for the still night scene (${still.background.slice(-40)})`
    );
    check(
        !(await moves(held.page)),
        'the night scene, as background, stands still'
    );
    await held.page.evaluate(() => {
        document.documentElement.dataset.splash = 'day';
    });
    await held.page.waitForTimeout(500);
    const stillDay = await look(held.page);
    check(
        stillDay.background.includes('splash-day.svg#s'),
        `reduced motion asks for the still day scene (${stillDay.background.slice(-40)})`
    );
    check(
        !(await moves(held.page)),
        'the day scene, as background, stands still'
    );
    for (const file of ['splash-night.svg', 'splash-day.svg']) {
        const scene = await sceneAnimations(calm, file);
        check(
            scene.ok && scene.count === 0,
            `${file} stands still (${scene.count})`
        );
    }
    held.release();
    await calm.close();
}
await browser.close();
process.exit(failures ? 1 : 0);
