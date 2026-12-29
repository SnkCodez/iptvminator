/**
 * Writes the start screen scenes, apps/web/src/assets/splash/splash-day.svg
 * and splash-night.svg, from one drawing: the two differ only in colours (and
 * the night's stars). Edit the drawing here and regenerate; do not edit the
 * SVG files by hand. See docs/architecture/workspace-shell.md#start-screen.
 *
 * Usage:
 *   node tools/splash/gen-splash.mjs [outDir]     write the two SVGs
 *   node tools/splash/gen-splash.mjs --check      fail if the saved SVGs no
 *                                                 longer match this drawing
 * outDir defaults to apps/web/src/assets/splash.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../..'
);
const CHECK = process.argv.includes('--check');
const outArg = process.argv.slice(2).find((arg) => arg !== '--check');
const out = path.resolve(
    outArg ?? path.join(ROOT, 'apps/web/src/assets/splash')
);

const C = {
    day: {
        sky: ['#FFE7CF', '#FFD2BA', '#F9B7BE', '#EE98B6'],
        sun: '#FFD36B',
        cloud: '#FFF4EA',
        house: '#4B3A7A',
        light: '#6B57A3',
        line: '#1B1633',
        win: '#FFD36B',
        ground: '#FBE9D7',
        dot: '#EBCBB6',
        road: '#F3D9C2',
        dash: '#E2BFA6',
        stars: false,
    },
    night: {
        sky: ['#0F0B22', '#171233', '#221A47', '#3A2D6B'],
        sun: '#F3E6C4',
        cloud: '#3B2F6E',
        house: '#211A45',
        light: '#3D3270',
        line: '#0B0818',
        win: '#FFD36B',
        ground: '#1E1840',
        dot: '#2C2456',
        road: '#2A2150',
        dash: '#3D3270',
        stars: true,
    },
};

// [x, y, w, h, windows (1 lit / 0 dark), chimney x or null]
const HOUSES = [
    [0, 370, 60, 70, [0, 1], null],
    [70, 390, 90, 50, [1, 1, 0], 138],
    [170, 350, 70, 90, [0, 1], null],
    [250, 380, 110, 60, [1, 1, 0], null],
    [370, 360, 60, 80, [0, 1], 408],
    [440, 394, 80, 46, [1, 1], null],
    [760, 376, 90, 64, [1, 0, 1], null],
    [860, 344, 70, 96, [1, 1], 908],
    [940, 384, 110, 56, [1, 0, 1], null],
    [1060, 356, 80, 84, [1, 0], null],
    [1150, 378, 130, 62, [0, 1, 1, 0], 1258],
];

// Stars of the night version: [x, y, size, blinks]
const STARS = [
    // Two stars moved down from the design (90,40 and 1180,40): there they
    // sat on the POWER and © SNKCODEZ labels.
    [60, 96, 8, 1],
    [300, 120, 4, 0],
    [420, 30, 4, 0],
    [520, 210, 8, 0],
    [700, 40, 4, 1],
    [820, 215, 4, 0],
    [940, 60, 8, 0],
    [1210, 96, 4, 0],
    [1230, 200, 8, 1],
    [60, 230, 4, 0],
    [380, 250, 4, 0],
    [1100, 250, 4, 0],
    [640, 250, 4, 1],
];

function scene(c) {
    const s = [];
    s.push(
        '<svg xmlns="http://www.w3.org/2000/svg" id="s" width="2560" height="720" viewBox="-640 0 2560 720" shape-rendering="crispEdges">'
    );
    s.push(
        '<style>.w{animation:w 1.6s steps(16) both}@keyframes w{from{transform:translateX(-688px)}}' +
            '.h{animation:h .5s steps(2) 1.6s infinite}@keyframes h{50%{transform:translateY(-8px)}}' +
            (c.stars
                ? '.b{animation:b 1s steps(2,start) infinite}@keyframes b{to{visibility:hidden}}'
                : '') +
            // An SVG drawn as a CSS background does not see the page's
            // reduced-motion setting: the page then asks for it as #s.
            '@media (prefers-reduced-motion:reduce){*{animation:none!important}}' +
            ':target,:target *{animation:none!important}</style>'
    );
    s.push(
        `<defs><pattern id="d" width="40" height="40" patternUnits="userSpaceOnUse" x="-640"><circle cx="20" cy="20" r="2" fill="${c.dot}" shape-rendering="auto"/></pattern>` +
            '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#22D3EE"/><stop offset="1" stop-color="#A855F7"/></linearGradient>'
    );
    // One 1280-wide tile of sky details and town, repeated to both sides.
    const t = [];
    for (const [x, y, w, h] of [
        [160, 70, 96, 16],
        [176, 54, 96, 16],
        [208, 54, 96, 16],
        [1000, 110, 128, 16],
        [1032, 94, 128, 16],
        [1064, 94, 128, 16],
    ]) {
        t.push(
            `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c.cloud}"/>`
        );
    }
    for (const [x, y, w, h, wins, chim] of HOUSES) {
        if (chim !== null) {
            t.push(
                `<rect x="${chim}" y="${y - 18}" width="12" height="18" fill="${c.line}"/>`
            );
        }
        t.push(
            `<rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h - 4}" fill="${c.house}" stroke="${c.line}" stroke-width="4"/>`
        );
        wins.forEach((lit, i) => {
            t.push(
                `<rect x="${x + 14 + i * 26}" y="${y + 16}" width="12" height="12" fill="${lit ? c.win : c.line}"/>`
            );
        });
    }
    s.push(`<g id="t">${t.join('')}</g></defs>`);

    const bands = [0, 110, 220, 317, 440];
    c.sky.forEach((colour, i) => {
        s.push(
            `<rect x="-640" y="${bands[i]}" width="2560" height="${bands[i + 1] - bands[i]}" fill="${colour}"/>`
        );
    });
    // Sun (day) or moon (night): a 16-cell pixel disc, 12 px per cell.
    s.push(
        `<path transform="translate(544 268) scale(12)" fill="${c.sun}" d="M4 1h8v1h1v1h1v1h1v8h-1v1h-1v1h-1v1h-8v-1h-1v-1h-1v-1h-1v-8h1v-1h1v-1h1z"/>`
    );
    // Stars are drawn here, not in the repeated tile: elements cloned by <use>
    // do not match `:target *`, so a blinking clone would ignore #s.
    if (c.stars) {
        for (const dx of [-1280, 0, 1280]) {
            for (const [x, y, z, b] of STARS) {
                s.push(
                    `<rect${b ? ' class="b"' : ''} x="${x + dx}" y="${y}" width="${z}" height="${z}" fill="#FFF4EA"/>`
                );
            }
        }
    }
    s.push(
        '<use href="#t" x="-1280"/><use href="#t"/><use href="#t" x="1280"/>'
    );
    // The two trees beside the road, with the light edge top and left.
    for (const x of [560, 680]) {
        s.push(
            `<rect x="${x + 2}" y="374" width="60" height="48" rx="12" fill="${c.light}" stroke="${c.line}" stroke-width="4" shape-rendering="auto"/>` +
                `<rect x="${x + 12}" y="384" width="48" height="36" rx="8" fill="${c.house}" shape-rendering="auto"/>` +
                `<rect x="${x + 24}" y="424" width="16" height="16" fill="${c.line}"/>`
        );
    }
    s.push(
        `<rect x="-640" y="440" width="2560" height="280" fill="${c.ground}"/>` +
            '<rect x="-640" y="440" width="2560" height="280" fill="url(#d)"/>' +
            `<rect x="-640" y="440" width="2560" height="4" fill="${c.line}"/>` +
            `<rect x="-640" y="512" width="2560" height="32" fill="${c.road}"/>` +
            `<path d="M-640 510H1920M-640 546H1920" stroke="${c.dash}" stroke-width="4" stroke-dasharray="12 12"/>`
    );
    // The hero walks in from the left, then hops on the road.
    s.push(
        '<g class="w"><g class="h"><g transform="translate(608 470) scale(4.5714)">' +
            `<path fill="url(#g)" stroke="${c.line}" stroke-width=".6" d="M0 0H2V1H4V2H6V3H8V4H10V5H12V6H14V8H12V9H10V10H8V11H6V12H4V13H2V14H0Z"/>` +
            '<rect x="3" y="5" width="2" height="2" fill="#1B1633"/><rect x="6" y="6" width="2" height="2" fill="#1B1633"/>' +
            '</g></g></g>'
    );
    s.push('</svg>');
    return s.join('\n') + '\n';
}

const files = {
    'splash-day.svg': scene(C.day),
    'splash-night.svg': scene(C.night),
};
if (CHECK) {
    // Line endings do not count: git may check the files out with CRLF.
    const stale = Object.entries(files).filter(([name, text]) => {
        const file = path.join(out, name);
        return (
            !existsSync(file) ||
            readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== text
        );
    });
    for (const [name] of stale) {
        console.error(`${name} does not match tools/splash/gen-splash.mjs`);
    }
    if (stale.length) {
        console.error('Run: node tools/splash/gen-splash.mjs');
        process.exit(1);
    }
    console.log('splash SVGs match the drawing');
} else {
    mkdirSync(out, { recursive: true });
    for (const [name, text] of Object.entries(files)) {
        writeFileSync(path.join(out, name), text);
    }
    console.log('written to', out);
}
