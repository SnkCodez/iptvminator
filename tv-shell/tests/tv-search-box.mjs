/**
 * The search box with the TV remote (tv.js, TV layout), at 1280×720 and 960×540:
 *
 *   OK / Search on the keyboard after typing    the app searches, the box and keyboard close and
 *                                               the focus lands on the first result
 *   Back from the results                       returns to the box, with the text typed
 *
 * On a section's search (live channels) and on the search page. Uses the mock provider's large
 * catalog (`many`/`pass`).
 *
 *   node tests/tv-search-box.mjs [--url http://127.0.0.1:43330] [--provider http://127.0.0.1:43331]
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
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function focusInfo(page) {
    return page.evaluate(() => {
        const a = document.activeElement;
        const box = document.querySelector('input[type="search"]');
        return {
            onBox: !!a && a === box,
            boxValue: box ? box.value : null,
            label: a && a !== document.body ? (a.getAttribute('aria-label') || a.innerText || a.tagName).replace(/\s+/g, ' ').trim().slice(0, 60) : '(nothing)',
            inContent: !!a && !a.closest('.app-rail, app-workspace-shell-header') && a.tagName !== 'INPUT',
        };
    });
}

async function waitFor(page, ms, test) {
    const start = Date.now();
    let s;
    do {
        s = await focusInfo(page);
        if (test(s)) return { ok: true, s };
        await sleep(100);
    } while (Date.now() - start < ms);
    return { ok: false, s };
}

async function open(page, path) {
    await page.goto(URL_ + path, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => !!window.__tvShell && !!document.querySelector('.app-rail a[href]'));
    await page.waitForTimeout(1500);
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

/** Types in the page's search box as with the TV's keyboard, then its OK / Search key. */
async function search(page, text) {
    await page.evaluate(() => document.querySelector('input[type="search"]')?.focus());
    await page.keyboard.type(text, { delay: 40 });
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
}

const browser = await chromium.launch();
for (const [width, height] of [[1280, 720], [960, 540]]) {
    console.log(`\n######## ${width}×${height}`);
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: false });
    const page = await context.newPage();
    const source = await addSource(page);

    for (const [name, path, text, expected] of [
        ['live channels', `${source}/live`, 'Channel 07', /Channel 07/],
        ['the search page', `${source}/search`, 'Movie 24', /Movie 24/],
    ]) {
        console.log(`${name}:`);
        await open(page, path);
        await search(page, text);
        let r = await waitFor(page, 6000, (s) => s.inContent && !s.onBox);
        check(r.ok, `OK closes the box and the focus lands on a result ("${r.s.label}")`);
        check(expected.test(r.s.label), `the first result matches "${text}"`);
        await page.keyboard.press('F9');
        r = await waitFor(page, 3000, (s) => s.onBox);
        check(r.ok && r.s.boxValue === text, `Back returns to the box with the text ("${r.s.boxValue}")`);
    }
    await context.close();
}

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exitCode = failures ? 1 : 0;
await browser.close();
