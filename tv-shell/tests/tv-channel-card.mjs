/**
 * The live channel card of tv.js (web player in fullscreen, TV layout, bridge simulated, Media3
 * off), at 1280×720 and 960×540:
 *
 *   position        across the bottom, ~20 px from the left, right and bottom edges
 *   logo            a logo that loads is visible; one that fails or takes more than 3 s leaves
 *                   the initials; its address never reaches the console
 *   initials        two words → their first letters, one word → its first two letters, a list
 *                   number in front does not count
 *   guide           with times: "programme · N min left" and a bar across the text block; without
 *                   them: no bar
 *   messages        the newer one (number, logo, epg*, colours) and the older {name, title, programme}
 *   text            name and programme on one line each, cut with "…"
 *   time            it goes away by itself after ~5 s (as Media3's)
 *   contrast        3:1 for the number, the name, the programme, the initials and the bar on its
 *                   rail, in every theme (messages with `colours`: the rail is colours.progressRail)
 *
 * The page's own channel messages are held back while a case is drawn, so each case shows only
 * its message. Uses the mock provider's large catalog (`many`/`pass`); logos are served by the
 * test from example.test.
 *
 *   node tests/tv-channel-card.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331] [--themes N]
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
const THEMES = Number(opt('--themes', '99'));
const LOGO = 'https://logo.example.test/';
// An invented logo: a square.
const LOGO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#3a6"/></svg>';

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const streams = async () => (await fetch(`${PROVIDER}/__open-streams`)).json();

async function waitFor(ms, test) {
    const start = Date.now();
    let value;
    do {
        value = await test();
        if (value) return value;
        await sleep(50);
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

const full = (page) => page.evaluate(() => !!document.fullscreenElement || !!document.querySelector('.tv-shell-fill'));
const barUp = (page) => page.evaluate(() => !!document.querySelector('app-web-player-view .player-controls__bar--visible'));

/** A channel of "Live Group 02" in fullscreen, its controls hidden. */
async function play(page, source) {
    await open(page, `${source}/live`);
    await page.evaluate(() => [...document.querySelectorAll('button.category-item')]
        .find((e) => e.innerText.includes('Live Group 02')).click());
    await page.locator('button.channel-content').first().waitFor({ timeout: 8000 });
    await page.waitForTimeout(400);
    await page.evaluate(() => [...document.querySelectorAll('button.channel-content')]
        .find((e) => e.innerText.includes('Live Group 02 Channel 01'))?.focus());
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
    const ok = await waitFor(8000, () => full(page));
    await waitFor(8000, async () => !(await barUp(page)));
    return !!ok;
}

async function stop(page) {
    await page.evaluate(() => window.__tvShell.back());
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__tvShell.back());
    await waitFor(4000, async () => (await streams()).live === 0);
}

let shown = 0;
/**
 * Shows `detail` as a channel change (tv.js counts it as one after a step it saw) and returns the
 * card's measures `wait` ms later.
 */
async function show(page, detail, wait = 400) {
    shown += 1;
    await page.evaluate(({ detail, n }) => {
        window.dispatchEvent(new CustomEvent('iptvnator:android-channel-step', { detail: { direction: 'none' } }));
        // A new title each time, so tv.js takes it for another channel.
        const title = detail.title ? detail.title + '⁣'.repeat(n % 7 + 1) : detail.title;
        window.dispatchEvent(new CustomEvent('iptvnator:tv-channel-info', { detail: { ...detail, title, __test: n } }));
    }, { detail, n: shown });
    await page.waitForTimeout(wait);
    return measure(page);
}

function measure(page) {
    return page.evaluate(() => {
        const card = document.querySelector('.tv-shell-channel-strip');
        if (!card || !card.isConnected) return null;
        const r = card.getBoundingClientRect();
        const q = (s) => card.querySelector('.tv-shell-channel-strip__' + s);
        const box = (el) => (el ? el.getBoundingClientRect() : null);
        const img = card.querySelector('img');
        const imgStyle = img ? getComputedStyle(img) : null;
        const title = q('title');
        const programme = q('programme');
        const one = (el) => {
            if (!el) return null;
            const cs = getComputedStyle(el);
            return {
                text: el.textContent,
                height: el.getBoundingClientRect().height,
                line: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3,
                nowrap: cs.whiteSpace === 'nowrap',
                ellipsis: cs.textOverflow === 'ellipsis',
                cut: el.scrollWidth > el.clientWidth,
            };
        };
        return {
            left: r.left, right: innerWidth - r.right, bottom: innerHeight - r.bottom, width: r.width, height: r.height,
            logo: q('logo')?.textContent ?? '',
            img: img ? { w: img.getBoundingClientRect().width, h: img.getBoundingClientRect().height, display: imgStyle.display } : null,
            number: q('number')?.textContent ?? '',
            title: one(title),
            programme: one(programme),
            text: box(q('text')),
            rail: box(q('rail')),
            railBg: q('rail') ? getComputedStyle(q('rail')).backgroundColor : '',
            barWidth: q('bar') ? q('bar').getBoundingClientRect().width : 0,
        };
    });
}

/** The card's colour pairs, with the contrast of each (backgrounds composited over black video). */
function contrasts(page) {
    return page.evaluate(() => {
        const parse = (s) => {
            const m = s.match(/rgba?\(([^)]+)\)/);
            if (m) {
                const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
                return [p[0], p[1], p[2], p[3] ?? 1];
            }
            const c = s.match(/color\(srgb ([^)]+)\)/);
            if (c) {
                const p = c[1].split(/[\s/]+/).filter(Boolean).map(Number);
                return [p[0] * 255, p[1] * 255, p[2] * 255, p[3] ?? 1];
            }
            return [0, 0, 0, 0];
        };
        const over = (top, under) => {
            const a = top[3];
            return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1);
        };
        const lum = (c) => {
            const ch = c.slice(0, 3).map((v) => {
                v /= 255;
                return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
        };
        const ratio = (a, b) => {
            const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
            return (x + 0.05) / (y + 0.05);
        };
        const card = document.querySelector('.tv-shell-channel-strip');
        const q = (s) => card.querySelector('.tv-shell-channel-strip__' + s);
        const cs = (el) => getComputedStyle(el);
        const bg = over(parse(cs(card).backgroundColor), [0, 0, 0, 1]);
        const text = (el) => over(parse(cs(el).color), bg);
        const circle = over(parse(cs(q('logo')).backgroundColor), bg);
        const rail = over(parse(cs(q('rail')).backgroundColor), bg);
        const bar = over(parse(cs(q('bar')).backgroundColor), rail);
        return {
            number: ratio(text(q('number')), bg),
            name: ratio(text(q('title')), bg),
            programme: ratio(text(q('programme')), bg),
            initials: ratio(over(parse(cs(q('logo')).color), circle), circle),
            bar: ratio(bar, rail),
        };
    });
}

/**
 * The `colours` a newer message carries, made as the page's bridge will make them (its
 * tvShellChannelCardColours, in the web's own step of this card, not on this branch yet): each theme
 * variable read on body and made opaque over the surface, as #RRGGBB; when the theme's rail is
 * under 3:1 with the bar, the rail is the text at 8% on the surface. `ownRail` says which.
 */
function testColours(page) {
    return page.evaluate(() => {
        const VARIABLES = {
            accent: '--app-selection-color', onAccent: '--app-selection-on-color',
            accentText: '--app-accent-text', surface: '--app-widget-header-bg',
            text: '--app-on-surface', textSecondary: '--app-body-color',
            progress: '--app-progress-color', progressRail: '--app-progress-rail',
        };
        const probe = document.createElement('span');
        probe.style.display = 'none';
        document.body.appendChild(probe);
        const read = (variable) => {
            probe.style.color = '';
            probe.style.color = `var(${variable})`;
            const s = getComputedStyle(probe).color;
            const n = (s.match(/[\d.]+/g) || []).map(Number);
            return s.startsWith('color(') ? [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1] : [n[0], n[1], n[2], n[3] ?? 1];
        };
        const over = (c, base) => [0, 1, 2].map((i) => Math.round(c[i] * c[3] + base[i] * (1 - c[3])));
        const hex = (c) => '#' + c.map((x) => x.toString(16).padStart(2, '0')).join('');
        const lum = (c) => c.map((x) => {
            x /= 255;
            return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
        }).reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i], 0);
        const ratio = (a, b) => {
            const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
            return (x + 0.05) / (y + 0.05);
        };
        const base = read(VARIABLES.surface).slice(0, 3);
        const out = {};
        const opaque = {};
        for (const [key, variable] of Object.entries(VARIABLES)) {
            opaque[key] = over(read(variable), base);
            out[key] = hex(opaque[key]);
        }
        probe.remove();
        out.ownRail = ratio(opaque.progress, opaque.progressRail) < 3;
        if (out.ownRail) out.progressRail = hex(over([...opaque.text, 0.08], base));
        return out;
    });
}

const minutes = 60000;
const epg = () => ({ epgStart: Date.now() - 20 * minutes, epgEnd: Date.now() + 40 * minutes });
const near = (value, want) => Math.abs(value - want) <= 2;

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    await context.addInitScript(() => {
        window.TvShell = { postMessage: () => {} };
        window.iptvnatorAndroidPlaybackEnabled = false;
        // Registered before tv.js: while a case is drawn, only the test's channel messages pass.
        window.addEventListener('iptvnator:tv-channel-info', (e) => {
            if (window.__onlyTest && !(e.detail && e.detail.__test)) e.stopImmediatePropagation();
        });
        // The mock's live stream has no picture Chromium can decode: say it plays (as tv-live-zapping.mjs).
        const started = new WeakSet();
        setInterval(() => {
            const video = document.querySelector('app-web-player-view video');
            if (!video || video.closest('app-portal-inline-player')) return;
            if (!started.has(video)) {
                started.add(video);
                const since = performance.now();
                Object.defineProperty(video, 'paused', { configurable: true, get: () => false });
                Object.defineProperty(video, 'currentTime', { configurable: true, get: () => (performance.now() - since) / 1000, set: () => {} });
                Object.defineProperty(video, 'readyState', { configurable: true, get: () => 4 });
                for (const type of ['loadeddata', 'canplay', 'playing']) video.dispatchEvent(new Event(type));
            }
            video.dispatchEvent(new Event('timeupdate'));
        }, 250);
    });
    await context.route(LOGO + '**', async (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === '/fails.png') return route.abort();
        if (path.startsWith('/slow')) await sleep(4000);
        if (path.startsWith('/late2')) await sleep(2000);
        return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: LOGO_SVG }).catch(() => {});
    });
    const page = await context.newPage();
    const logged = [];
    page.on('console', (m) => logged.push(m.text()));
    const source = await addSource(page);
    let most = 0;
    const watch = setInterval(async () => { most = Math.max(most, (await streams()).live); }, 100);

    check(await play(page, source), 'a channel plays in fullscreen');
    await page.evaluate(() => { window.__onlyTest = true; });

    console.log('1. the newer message: position, logo, number, guide, bar');
    let c = await show(page, {
        name: 'Example News', title: '4. Example News', programme: 'Morning Show · 08:00–09:00',
        number: 4, logo: LOGO + 'ok.png', initials: 'EN', epgTitle: 'Morning Show', ...epg(),
        colours: await testColours(page),
    }, 800);
    check(!!c, 'the card is on screen');
    if (!c || !c.title || !c.text) {
        // An older tv.js: one line of text in the top left corner, without the card's parts.
        check(false, 'the card has its parts (logo, title, text): this tv.js still draws the old strip, the rest is skipped');
        clearInterval(watch);
        await context.close();
        continue;
    }
    check(near(c.left, 20) && near(c.right, 20) && near(c.bottom, 20),
        `~20 px from the left, right and bottom (${c.left.toFixed(1)}, ${c.right.toFixed(1)}, ${c.bottom.toFixed(1)})`);
    check(!!c.img && c.img.w > 0 && c.img.h > 0 && c.img.display !== 'none',
        `a logo that loads is visible (${c.img ? `${c.img.w}×${c.img.h}, display ${c.img.display}` : 'no image'})`);
    check(c.number === '4' && /Example News$/.test(c.title.text), `the number and the name ("${c.number}" · "${c.title.text}")`);
    check(/Morning Show · 08:00–09:00 · (quedan 40 min|40 min left)/.test(c.programme.text), `programme · times · what is left ("${c.programme.text}")`);
    check(!!c.rail && near(c.rail.left, c.text.left) && near(c.rail.width, c.text.width), 'the bar runs across the whole text block');
    check(Math.abs(c.barWidth / c.rail.width - 1 / 3) < 0.02, `its progress is a third (${(c.barWidth / c.rail.width * 100).toFixed(1)}%)`);

    console.log('2. long texts stay on one line, cut with "…"');
    const long = 'Example Channel With A Very Long Name '.repeat(4).trim();
    c = await show(page, { name: long, title: '12. ' + long, programme: 'A Programme With A Long Title '.repeat(5).trim(), number: 12, ...epg() });
    for (const [label, part] of [['name', c.title], ['programme', c.programme]]) {
        check(part.nowrap && part.ellipsis && part.cut && part.height <= part.line * 1.2,
            `the ${label}: one line (${part.height.toFixed(0)} px), cut with "…"`);
    }
    check(c.right >= 18, `the card does not grow past the right edge (${c.right.toFixed(1)} px)`);

    console.log('3. without guide times: no bar');
    c = await show(page, { name: 'Example Sport', title: '7. Example Sport', programme: '', number: 7, logo: '', initials: 'ES', epgTitle: '', epgStart: null, epgEnd: null, colours: null });
    check(!c.rail && !c.programme, 'no bar and no programme line');
    check(c.logo === 'ES' && !c.img, `no logo: the initials ("${c.logo}")`);

    console.log('4. the older message {name, title, programme}');
    c = await show(page, { name: 'Example Movies', title: '9. Example Movies', programme: 'Film · 20:00–22:00' });
    check(/^9\. Example Movies/.test(c.title.text) && !c.number, `its title as it comes ("${c.title.text}")`);
    check(c.programme && c.programme.text === 'Film · 20:00–22:00', `its programme ("${c.programme && c.programme.text}")`);
    check(c.logo === 'EM' && !c.rail, `the initials of its name ("${c.logo}"), no bar`);
    for (const [name, want] of [['Sport', 'SP'], ['News 24', 'N2'], ['12. Example Sport', 'ES'], ['x', 'X']]) {
        c = await show(page, { name, title: name, programme: '' }, 200);
        check(c.logo === want, `initials of "${name}": "${want}" ("${c.logo}")`);
    }

    console.log('5. a logo that fails, or takes more than 3 s: the initials');
    c = await show(page, { name: 'Example Kids', title: '5. Example Kids', programme: '', number: 5, logo: LOGO + 'fails.png', initials: 'EK' }, 800);
    check(c.logo === 'EK' && !c.img, `failed: the initials ("${c.logo}")`);
    const music = { name: 'Example Music', title: '6. Example Music', programme: '', number: 6, logo: LOGO + 'slow.png', initials: 'EM' };
    c = await show(page, music, 800);
    check(c.logo === 'EM' && !!c.img && c.img.display === 'none', `while it loads: the initials, the picture hidden ("${c.logo}")`);
    await page.waitForTimeout(2600);
    c = await measure(page);
    check(c.logo === 'EM' && !c.img, `still loading after 3 s: the initials ("${c.logo}")`);
    await page.waitForTimeout(1200);
    c = await measure(page);
    check(c.logo === 'EM' && !c.img, `when it arrives at 4 s, the initials stay ("${c.logo}")`);

    console.log('5b. repaints with the same logo');
    const late = { name: 'Example Films', title: '8. Example Films', programme: '', number: 8, logo: LOGO + 'late2.png', initials: 'EF' };
    await show(page, late, 1200);
    c = await show(page, { ...late, programme: 'Guide update' }, 1400);
    check(!!c.img && c.img.w > 0 && c.img.display !== 'none', 'a repaint while it loads: the logo shows once it arrives (2 s)');
    c = await show(page, { ...late, programme: 'Another update' }, 150);
    check(!!c.img && c.img.w > 0 && c.img.display !== 'none', 'a repaint once it loaded: the logo at once');
    const slowB = { name: 'Example Docs', title: '3. Example Docs', programme: '', number: 3, logo: LOGO + 'slow-b.png', initials: 'ED' };
    await show(page, slowB, 2500);
    c = await show(page, { ...slowB, programme: 'Guide update' }, 2000);
    check(c.logo === 'ED' && !c.img, `a repaint does not give it 3 s more: at 4.5 s, the initials ("${c.logo}")`);
    c = await show(page, { name: 'Example Music', title: '6. Example Music', programme: '', number: 6, logo: 'ftp://logo.example.test/a.png', initials: 'EM' }, 200);
    check(c.logo === 'EM' && !c.img, 'an address that is not http/https: the initials');
    check(!logged.some((t) => t.includes('logo.example.test')), 'no logo address in the console');

    console.log('6. it goes away by itself after ~5 s');
    c = await show(page, { name: 'Example News', title: '4. Example News', programme: '' }, 4500);
    check(!!c, 'still there after 4.5 s');
    await page.waitForTimeout(1100);
    check(!(await measure(page)), 'gone after 5.6 s');

    console.log('7. colours: null → the theme\'s rail');
    c = await show(page, { name: 'Example News', title: '4. Example News', programme: 'News', number: 4, ...epg(), colours: null });
    const themeRail = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.background = 'var(--app-progress-rail)';
        document.body.appendChild(probe);
        const bg = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return bg;
    });
    check(c.railBg === themeRail, `the rail is var(--app-progress-rail) (${c.railBg})`);

    console.log('8. contrast 3:1 in every theme (messages with colours)');
    await page.evaluate(() => { window.__onlyTest = false; });
    await stop(page);
    await open(page, '/workspace/settings/appearance');
    const themes = await page.evaluate(() => [...document.querySelectorAll('.theme-palette')]
        .map((e) => (e.getAttribute('aria-label') || e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 24)));
    check(themes.length === 13, `13 themes (${themes.length})`);
    for (let t = 0; t < Math.min(themes.length, THEMES); t++) {
        await open(page, '/workspace/settings/appearance');
        await page.locator('.theme-palette').nth(t).focus();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(500);
        if (!(await play(page, source))) {
            check(false, `${themes[t]}: the channel did not play`);
            continue;
        }
        await page.evaluate(() => { window.__onlyTest = true; });
        const colours = await testColours(page);
        c = await show(page, { name: 'Example News', title: '4. Example News', programme: 'Morning Show · 08:00–09:00', number: 4, logo: '', initials: 'EN', ...epg(), colours });
        const want = `rgb(${[1, 3, 5].map((i) => parseInt(colours.progressRail.slice(i, i + 2), 16)).join(', ')})`;
        check(!!c.rail && c.railBg === want, `${themes[t]}: the rail is colours.progressRail (${c.railBg}, sent ${colours.progressRail})`);
        const k = await contrasts(page);
        const low = Object.entries(k).filter(([, v]) => v < 3);
        check(!low.length, `${themes[t]}: 3:1 or more (${Object.entries(k).map(([n, v]) => `${n} ${v.toFixed(2)}`).join(', ')}; rail ${colours.ownRail ? 'text at 8%' : 'the theme\'s'})`);
        await page.evaluate(() => { window.__onlyTest = false; });
        await stop(page);
    }
    clearInterval(watch);
    check(most <= 1, `never more than one live connection (most at once: ${most})`);
    await context.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
