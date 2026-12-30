#!/usr/bin/env node
/**
 * The TV app's native start screen (theme step C, commit 4b) shows a still of
 * the page's scene: res/drawable/dialioplayer_start_{day,night}.xml, written
 * by tools/splash/gen-splash.mjs. This draws each VectorDrawable (turned back
 * into SVG) and the page's SVG (its 1280×720 middle, without the hero and
 * without animations) in Chromium, at 1280×720 and 960×540, and compares them
 * pixel by pixel:
 *
 *   same scene          at most 0.01 % of pixels differ (the hero alone is
 *                       about 0.2 %, checked as a control)
 *   no hero, no title   the still is the scene only
 *   colours             the window colours of the theme spec: Day cream
 *                       #FBE9D7 (its ground), Night #0F0B22 (its top sky)
 *
 * Reads the files from the repository; needs no server and no provider.
 *
 * Usage: node tests/tv-start-scene-still.mjs
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const repo = (p) => new URL('../../' + p, import.meta.url);
const read = (p) => readFileSync(repo(p), 'utf8');
const RES = 'tv-shell/android/app/src/main/res/';

let failures = 0;
function check(cond, msg) {
    if (!cond) failures += 1;
    console.log((cond ? '  ✓ ' : '  ✗ ') + msg);
}

/** A VectorDrawable as an SVG of its viewport. */
function vectorToSvg(xml) {
    const width = /android:viewportWidth="([0-9.]+)"/.exec(xml)[1];
    const height = /android:viewportHeight="([0-9.]+)"/.exec(xml)[1];
    const body = xml
        .split('\n')
        .map((line) => {
            const group =
                /<group android:translateX="([-0-9.]+)" android:translateY="([-0-9.]+)" android:scaleX="([0-9.]+)" android:scaleY="([0-9.]+)">/.exec(
                    line
                );
            if (group) {
                return `<g transform="translate(${group[1]} ${group[2]}) scale(${group[3]} ${group[4]})">`;
            }
            if (line.includes('</group>')) return '</g>';
            const path = /<path (.*)\/>/.exec(line);
            if (!path) return '';
            const attr = (name) =>
                (new RegExp(`android:${name}="([^"]+)"`).exec(path[1]) ||
                    [])[1];
            const d = attr('pathData');
            const stroke = attr('strokeColor');
            // Round shapes (arcs) are smooth in the page too; the rest is pixel art.
            const smooth = /a/.test(d) ? ' shape-rendering="auto"' : '';
            return (
                `<path fill="${attr('fillColor')}"` +
                (stroke
                    ? ` stroke="${stroke}" stroke-width="${attr('strokeWidth')}"`
                    : '') +
                `${smooth} d="${d}"/>`
            );
        })
        .join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges">${body}</svg>`;
}

/** The page's scene as its first frame shows it: no animation, no hero. */
function pageStill(svg) {
    return svg
        .replace(/<style>.*?<\/style>/s, '')
        .replace(/<g class="w">.*?<\/g><\/g><\/g>/s, '');
}

async function compare(page, label, vectorSvg, pageSvg, width, height) {
    return page.evaluate(
        async ([a, b, w, h]) => {
            const draw = async (svg, dx, dw) => {
                const img = new Image();
                img.src =
                    'data:image/svg+xml;charset=utf-8,' +
                    encodeURIComponent(svg);
                await img.decode();
                const canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, dx, 0, dw, h);
                return ctx.getImageData(0, 0, w, h).data;
            };
            // The page's SVG is 2560 wide from x = -640: its middle 1280 fill the screen.
            const scale = h / 720;
            const still = await draw(a, 0, 1280 * scale);
            const scene = await draw(b, -640 * scale, 2560 * scale);
            let differ = 0;
            for (let i = 0; i < still.length; i += 4) {
                const d = Math.max(
                    Math.abs(still[i] - scene[i]),
                    Math.abs(still[i + 1] - scene[i + 1]),
                    Math.abs(still[i + 2] - scene[i + 2])
                );
                if (d > 48) differ += 1;
            }
            return differ / (w * h);
        },
        [vectorSvg, pageSvg, width, height]
    );
}

const colours = read(RES + 'values/dialioplayer_start_colours.xml');
const browser = await chromium.launch();
const page = await browser.newPage();
for (const name of ['night', 'day']) {
    const vector = read(RES + `drawable/dialioplayer_start_${name}.xml`);
    const svg = read(`apps/web/src/assets/splash/splash-${name}.svg`);
    console.log(`\n######## ${name}`);
    check(
        !/url\(#g\)|#22D3EE|#A855F7/.test(vector),
        `${name}: no hero in the still (its colours are absent)`
    );
    check(
        !/<text|POWER|SNKCODEZ/i.test(vector),
        `${name}: no title or labels in the still`
    );
    const want = { day: '#FBE9D7', night: '#0F0B22' }[name];
    check(
        colours.includes(`name="dialioplayer_start_${name}">${want}<`) &&
            svg.includes(`fill="${want}"`),
        `${name}: the window colour is the spec's ${want}, a colour of the scene`
    );
    for (const [width, height] of [
        [1280, 720],
        [960, 540],
    ]) {
        const share = await compare(
            page,
            name,
            vectorToSvg(vector),
            pageStill(svg),
            width,
            height
        );
        check(
            share <= 0.0001,
            `${name} ${width}×${height}: the still is the page's scene (${(share * 100).toFixed(3)} % of pixels differ)`
        );
    }
}
// The comparison itself can tell scenes apart: the night still is not the day
// scene, and the page's scene with its hero is not the still.
const night = vectorToSvg(read(RES + 'drawable/dialioplayer_start_night.xml'));
const daySvg = read('apps/web/src/assets/splash/splash-day.svg');
const nightSvg = read('apps/web/src/assets/splash/splash-night.svg');
const other = await compare(
    page,
    'control',
    night,
    pageStill(daySvg),
    1280,
    720
);
check(
    other > 0.5,
    `control: night still against the day scene differs (${(other * 100).toFixed(1)} %)`
);
const hero = await compare(
    page,
    'control',
    night,
    nightSvg.replace(/<style>.*?<\/style>/s, ''),
    1280,
    720
);
check(
    hero > 0.001,
    `control: the scene with its hero differs (${(hero * 100).toFixed(3)} %)`
);
await browser.close();

if (failures) {
    console.log(`\n${failures} check(s) failed`);
    process.exit(1);
}
console.log('\nall checks passed');
