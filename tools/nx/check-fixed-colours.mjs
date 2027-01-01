import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Fixed colours: a colour written as a literal instead of a theme role
 * (`var(--app-…)`). A theme can only recolour what reads a role, so a literal
 * is a spot no theme can reach. Literals are hex colours (`#fff`), the colour
 * functions rgb(a), hsl(a), hwb, lab, lch, oklab, oklch and color(), and the
 * CSS named colours (`white`, `red`…). transparent, currentColor, inherit,
 * initial, unset and none are not colours of a theme and are not counted.
 *
 * The check reads every stylesheet that changed since a base commit (new,
 * edited or renamed) and fails on any literal there that is not one of the
 * EXCEPTIONS below, each with its reason. There is no baseline: touching a
 * file that still has old literals means moving them to roles or writing
 * them down as exceptions. Files nobody touches are not read; their
 * literals cannot grow without touching them.
 *
 * Base: `--base <commit>` or FIXED_COLOURS_BASE; without one, where HEAD
 * left master. CI passes, on a push to master, the commit before the push
 * (all its commits are checked); on any other branch, where it left master
 * (the whole branch is checked on every push); on a PR, its base. The
 * working tree and untracked files count too, so a local run covers
 * uncommitted edits.
 *
 * Not counted:
 * - the THEME_FILES, which define the roles;
 * - in stylesheets, a literal that is the fallback of `var(--x, colour)`:
 *   the role wins, and styles:theme-references fails when nothing declares
 *   it. tv.js is not read by that check, so there its fallbacks count too;
 * - the properties box-shadow, text-shadow, filter, mask and mask-* (also
 *   with -webkit- or -moz-): they darken or cut out, they do not paint a
 *   theme colour. Any other prefixed property (`-webkit-text-fill-color`) is
 *   read like the unprefixed one.
 *
 * Not checked at all: colours set from code (`el.style.color = …`,
 * setProperty), a Sass function or mixin argument without a name
 * (`@include tint(#f00)`), inline styles in templates and TypeScript, the
 * rest of a value after a Sass interpolation `#{…}`, and the CSS system
 * colours (Canvas, Highlight…). Known false alarm: a file name in an
 * unquoted url() (`url(img/white.png)` counts `white`); quote the url.
 * Exceptions count per file and colour, not per place: removing one allowed
 * use and adding the same colour elsewhere in that file still passes.
 */

/** They define the roles; each with the reason it is a theme file. */
export const THEME_FILES = {
    'apps/web/src/_theme-palettes.scss':
        'The --app-* roles of every theme (light, dark and the presets).',
    'apps/web/src/_settings-theme.scss':
        'The --settings-* roles of the Settings pages, light and dark.',
    'apps/web/src/_dark-variant-themes.scss':
        'The Angular Material palettes of Night Owl, Black OLED and High Contrast.',
    'apps/web/src/_warm-theme.scss':
        'The Angular Material palettes of Cream and Mocha.',
    'apps/web/src/_more-preset-themes.scss':
        'The Angular Material palettes of Pocket, Neon, Dungeon, Blaugrana and Purple and Gold.',
    'libs/ui/styles/_scales.scss':
        'The --app-status-* roles (status-light / status-dark, included by the theme palettes) and the --app-elev-* shadow tokens.',
};

/** What the check reads when it changed. */
const SCANNED_PATHSPECS = [
    'apps/web/*.scss',
    'apps/web/*.css',
    'libs/*.scss',
    'libs/*.css',
    'tv-shell/android/app/src/main/assets/tvshell/tv.js',
];

const TV_JS = 'tv-shell/android/app/src/main/assets/tvshell/tv.js';

const OVER_ART =
    'Drawn over a poster or episode image: it keeps its fixed palette like the controls over the video.';

const BEFORE_STEP_B =
    'Already there before theme step B, which touched this file only to read the accent or live as text, or the progress colour on a bar; to move to roles in a later step.';

/** Literals that stay fixed on purpose: file -> reason and allowed counts. */
export const EXCEPTIONS = {
    'libs/ui/styles/_content-grid.scss': {
        reason: `Type badge, remove button, title veil and the title over the poster. ${OVER_ART}`,
        colours: {
            'rgba(0,0,0,0.85)': 1,
            '#fff': 2,
            white: 1,
            '#ef5350': 1,
            '#ffa726': 1,
            '#42a5f5': 1,
            '#66bb6a': 1,
            'rgba(0,0,0,0.5)': 1,
            'rgba(0,0,0,0.8)': 1,
            'rgba(0,0,0,0)': 1,
            'rgba(0,0,0,0.72)': 1,
            'rgba(0,0,0,0.88)': 1,
        },
    },
    'libs/workspace/dashboard/feature/src/lib/rails/dashboard-rail.component.scss':
        {
            reason: `Progress bar, actions button and row arrows. ${OVER_ART}`,
            colours: {
                'rgba(0,0,0,0.55)': 1,
                '#fff': 2,
                'rgba(255,255,255,0.14)': 1,
                'rgba(0,0,0,0.72)': 1,
                'rgba(0,0,0,0.88)': 1,
            },
        },
    'libs/portal/shared/ui/src/lib/components/content-rail-shell/content-rail-shell.component.scss':
        {
            reason: `Row arrows. ${OVER_ART}`,
            colours: {
                'rgba(255,255,255,0.14)': 1,
                'rgba(0,0,0,0.72)': 1,
                '#fff': 1,
                'rgba(0,0,0,0.88)': 1,
            },
        },
    'libs/ui/components/src/lib/season-container/episode-item.component.scss': {
        reason: `Badge, progress, play button, actions and label. ${OVER_ART}`,
        colours: {
            'rgba(5,7,11,0.7)': 1,
            '#4ade80': 2,
            'rgba(0,0,0,0.5)': 1,
            'rgba(5,7,11,0.35)': 1,
            'rgba(242,244,248,0.95)': 1,
            '#0a0e14': 2,
            'rgba(5,7,11,0.72)': 2,
            'rgba(242,244,248,0.86)': 1,
            'rgba(255,255,255,0.14)': 1,
            '#fff': 1,
            '#e7ecf3': 1,
        },
    },
    'libs/workspace/dashboard/feature/src/lib/rails/dashboard-hero.component.scss':
        {
            reason: 'The drawn backdrop that replaces a missing hero image: computed from --hero-hue, not an interface colour.',
            colours: {
                'hsl(var(--hero-hue) var(--hero-fallback-from))': 1,
                'hsl(calc(var(--hero-hue) + 60) var(--hero-fallback-to))': 1,
                'hsl(var(--hero-hue,220) 60% 45%/0.45)': 1,
            },
        },
    'libs/ui/components/src/lib/content-hero/content-hero.component.scss': {
        reason: 'The poster drop shadow, kept in --poster-shadow and read only by box-shadow: it darkens, it does not paint a theme colour.',
        colours: { 'rgba(0,0,0,0.5)': 1, 'rgba(0,0,0,0.6)': 1 },
    },
    'libs/workspace/shell/feature/src/lib/workspace-shell/components/workspace-shell-import-overlay/workspace-shell-import-overlay.component.scss':
        {
            reason: 'The sync scene is the start screen drawing: the sky colour of the Night and Day pictures fills beside them, and the faint lines are the start screen Night LCD lines (the sky colours are those of #initial-splash in apps/web/src/index.html). The text box over it reads theme roles.',
            colours: {
                '#1e1840': 1,
                '#fbe9d7': 1,
                'rgba(251,233,215,0.05)': 2,
            },
        },
    'apps/web/src/m3-theme.scss': {
        reason: 'Outlined inputs mix 7% white into --app-widget-bg in every theme, so the field sits slightly above its surface.',
        colours: { white: 1 },
    },
    'apps/web/src/app/settings/settings.component.scss': {
        reason: BEFORE_STEP_B,
        colours: { '#4ade80': 1 },
    },
    'libs/ui/components/src/lib/detail-ui/detail-icon-button.component.scss': {
        reason: BEFORE_STEP_B,
        colours: { '#4ade80': 1 },
    },
    'libs/ui/epg/src/lib/epg-list-view/epg-list-view.component.scss': {
        reason: BEFORE_STEP_B,
        colours: { 'rgba(255,91,110,0.14)': 1, 'rgba(255,91,110,0.32)': 1 },
    },
    'libs/ui/epg/src/lib/epg-progress-panel/epg-progress-panel-view.component.scss':
        {
            reason: BEFORE_STEP_B,
            colours: { '#a78bfa': 1 },
        },
    'libs/ui/epg/src/lib/epg-source-status/epg-source-status.component.scss': {
        reason: BEFORE_STEP_B,
        colours: { '#a78bfa': 1 },
    },
    'libs/portal/shared/ui/src/lib/components/grid-list/grid-list.component.scss':
        {
            reason: BEFORE_STEP_B,
            colours: {
                'rgba(0,0,0,0.85)': 2,
                'rgba(255,255,255,0.88)': 1,
                '#4ade80': 1,
            },
        },
    'libs/ui/epg/src/lib/epg-timeline/epg-timeline.component.scss': {
        reason: BEFORE_STEP_B,
        colours: { 'rgba(255,91,110,0.14)': 1, 'rgba(255,91,110,0.32)': 1 },
    },
    'libs/ui/epg/src/lib/epg-timeline/epg-timeline-track.component.scss': {
        reason: BEFORE_STEP_B,
        colours: { 'rgba(255,210,74,0.06)': 1 },
    },
    'libs/ui/playback/src/lib/audio-player/audio-player.component.scss': {
        reason: BEFORE_STEP_B,
        colours: { '#fff': 3 },
    },
    'libs/ui/playback/src/lib/embedded-mpv-player/embedded-mpv-player.component.scss':
        {
            reason: BEFORE_STEP_B,
            colours: {
                '#000': 1,
                '#fff': 5,
                '#ffffff': 1,
                'rgba(0,0,0,0.82)': 1,
                'rgba(255,255,255,0.14)': 1,
                'rgba(255,255,255,0.85)': 1,
            },
        },
    'libs/ui/styles/_detail-view.scss': {
        reason: BEFORE_STEP_B,
        colours: { 'rgba(0,0,0,0.3)': 1, 'rgba(0,0,0,0.6)': 1 },
    },
    'libs/workspace/shell/feature/src/lib/workspace-keyboard-shortcuts/workspace-keyboard-shortcuts-dialog.component.scss':
        {
            reason: BEFORE_STEP_B,
            colours: { black: 1, white: 1 },
        },
    [TV_JS]: {
        reason: 'The video area stays black in every theme (#000). The other values are fallbacks: of the --app-tv-* roles (equal to the roles) and of --app-focus-ring (#7cc4ff), because tv.js can run over a page that does not declare them.',
        colours: {
            '#000': 2,
            '#7cc4ff': 1,
            'rgba(0,0,0,.82)': 1,
            'rgba(255,255,255,.22)': 1,
            '#fff': 3,
            'rgba(0,0,0,.55)': 1,
            'rgba(0,0,0,.78)': 1,
        },
    },
};

/** CSS named colours (CSS Color 4), without the keywords that are not a colour. */
const NAMED_COLOURS = new Set(
    (
        'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue ' +
        'blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk ' +
        'crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki ' +
        'darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen ' +
        'darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue ' +
        'dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite ' +
        'gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki ' +
        'lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
        'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen ' +
        'lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen ' +
        'magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen ' +
        'mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream ' +
        'mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid ' +
        'palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum ' +
        'powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown ' +
        'seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen ' +
        'steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
    ).split(' ')
);

/** Properties that darken or cut out: their colours are not counted. */
const SKIPPED_PROPERTY =
    /^(?:-webkit-|-moz-)?(?:box-shadow|text-shadow|filter|mask(?:-[a-z-]+)?)$/;

const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/iy;
const FUNC = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/iy;
const WORD = /[a-z]+(?![\w-]|\()/iy;
// A property (also with a vendor prefix, `-webkit-text-fill-color`), a custom
// property or a Sass variable, private ones included (`--_tint`, `$-tint`).
const DECLARATION =
    /(?<![\w$@-])(--[\w-]+|\$[\w-]+|(?:-[a-z]+-)?[a-z][\w-]*)\s*:(?!:)([^;{}]*?)(?=[;{}]|$)/gis;

/** Blanks comments (keeping newlines, so lines still match) outside strings. */
export function blankComments(source) {
    let out = '';
    let quote = null;
    for (let i = 0; i < source.length; i++) {
        const ch = source[i];
        if (quote) {
            out += ch;
            if (ch === '\\' && i + 1 < source.length) out += source[++i];
            else if (ch === quote) quote = null;
            continue;
        }
        if (ch === '"' || ch === "'" || ch === '`') {
            quote = ch;
            out += ch;
            continue;
        }
        let end = -1;
        if (source.startsWith('/*', i)) {
            const close = source.indexOf('*/', i + 2);
            end = close === -1 ? source.length : close + 2;
        } else if (source.startsWith('//', i) && source[i - 1] !== ':') {
            // `:` before it is an unquoted url(http://…), not a comment.
            const newline = source.indexOf('\n', i);
            end = newline === -1 ? source.length : newline;
        }
        if (end === -1) {
            out += ch;
            continue;
        }
        out += source.slice(i, end).replace(/[^\n]/g, ' ');
        i = end - 1;
    }
    return out;
}

/** Index just past the `)` that closes the call opened before `start`. */
function closeOf(text, start) {
    let depth = 1;
    for (let i = start; i < text.length; i++) {
        if (text[i] === '(') depth += 1;
        else if (text[i] === ')' && --depth === 0) return i + 1;
    }
    return text.length;
}

/**
 * `RGBA(0, 0, 0, .5)` and `rgba(0,0,0,.5)` are the same literal. Only the
 * spaces next to `(`, `,`, `)` and `/` go; `hsl(var(--a) var(--b))` keeps the
 * one between its two parts.
 */
export const normalise = (colour) =>
    colour
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .replace(/\(\s/g, '(')
        .replace(/\s\)/g, ')')
        .replace(/\s?([,/])\s?/g, '$1');

/**
 * Every counted literal in one declaration value. With `countFallbacks`, the
 * fallback of a var() counts too (tv.js).
 */
export function literalsInValue(
    property,
    value,
    { countFallbacks = false } = {}
) {
    if (SKIPPED_PROPERTY.test(property.toLowerCase())) return [];
    const found = [];
    // Open calls; a var() frame becomes a fallback once its first comma passes.
    const stack = [];
    for (let i = 0; i < value.length; i++) {
        const ch = value[i];
        // A quoted string (a font name, `content`) holds no colour; an
        // unmatched quote (a tv.js string that goes on) is an ordinary char.
        if (ch === '"' || ch === "'") {
            const close = value.indexOf(ch, i + 1);
            if (close !== -1) {
                i = close;
                continue;
            }
        }
        const wordStart = !/[\w$#.@-]/.test(value[i - 1] ?? '');
        HEX.lastIndex = i;
        FUNC.lastIndex = i;
        WORD.lastIndex = i;
        let end = -1;
        if (ch === '#' && HEX.test(value)) end = HEX.lastIndex;
        else if (wordStart && /[a-z]/i.test(ch) && FUNC.test(value)) {
            end = closeOf(value, FUNC.lastIndex);
        } else if (
            wordStart &&
            /[a-z]/i.test(ch) &&
            WORD.test(value) &&
            NAMED_COLOURS.has(value.slice(i, WORD.lastIndex).toLowerCase())
        ) {
            end = WORD.lastIndex;
        }
        if (end !== -1) {
            const ignored =
                !countFallbacks &&
                stack.some((f) => f.name === 'var' && f.comma);
            if (!ignored)
                found.push({
                    offset: i,
                    colour: normalise(value.slice(i, end)),
                });
            i = end - 1;
            continue;
        }
        if (wordStart && /[a-z]/i.test(ch)) {
            // Skip the rest of a word that is not a colour (`orangered-x`, `linear-gradient`).
            const word = value.slice(i).match(/^[\w-]+/)[0];
            if (value[i + word.length] !== '(') {
                i += word.length - 1;
                continue;
            }
        }
        if (ch === '(') {
            const name = (value.slice(0, i).match(/([\w-]+)$/) ?? [])[1] ?? '';
            stack.push({ name: name.toLowerCase(), comma: false });
        } else if (ch === ')') stack.pop();
        else if (ch === ',' && stack.length)
            stack[stack.length - 1].comma = true;
    }
    return found;
}

/** Counted literals of one file, with their line numbers. */
export function findFixedColours(file, source) {
    const text = blankComments(source);
    const options = { countFallbacks: file === TV_JS };
    const out = [];
    for (const match of text.matchAll(DECLARATION)) {
        const valueStart = match.index + match[0].length - match[2].length;
        for (const { offset, colour } of literalsInValue(
            match[1],
            match[2],
            options
        )) {
            const line = text.slice(0, valueStart + offset).split('\n').length;
            out.push({ file, line, colour });
        }
    }
    return out;
}

/** Literals the exceptions do not cover, file by file. */
export function checkFixedColours(findings, exceptions = EXCEPTIONS) {
    const extra = [];
    for (const [file, items] of Object.entries(
        Object.groupBy(findings, (f) => f.file)
    )) {
        const room = new Map(Object.entries(exceptions[file]?.colours ?? {}));
        for (const item of items) {
            const left = room.get(item.colour) ?? 0;
            if (left > 0) room.set(item.colour, left - 1);
            else extra.push(item);
        }
    }
    return extra;
}

/** Exceptions of the checked files that allow more than the file still has. */
export function findUnusedExceptions(
    findings,
    checkedFiles,
    exceptions = EXCEPTIONS
) {
    const unused = [];
    for (const file of checkedFiles) {
        for (const [colour, count] of Object.entries(
            exceptions[file]?.colours ?? {}
        )) {
            const used = findings.filter(
                (f) => f.file === file && f.colour === colour
            ).length;
            if (used < count) unused.push({ file, colour, count, used });
        }
    }
    return unused;
}

const git = (rootDir, args) =>
    // No shell: see check-material-token-overrides.mjs.
    execFileSync('git', args, {
        cwd: rootDir,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
    })
        .split('\n')
        .filter(Boolean);

/** Where HEAD left master (origin/master when there is one). */
export function defaultBase(rootDir) {
    for (const ref of ['origin/master', 'master']) {
        try {
            return git(rootDir, ['merge-base', ref, 'HEAD'])[0];
        } catch {
            // Try the next name.
        }
    }
    throw new Error('No base: pass --base <commit> (or FIXED_COLOURS_BASE).');
}

/** Scanned files added, changed or renamed since `base`, committed or not. */
export function changedFiles(rootDir, base) {
    const changed = git(rootDir, [
        'diff',
        '--name-only',
        '--diff-filter=ACMR',
        base,
        '--',
        ...SCANNED_PATHSPECS,
    ]);
    const untracked = git(rootDir, [
        'ls-files',
        '--others',
        '--exclude-standard',
        '--',
        ...SCANNED_PATHSPECS,
    ]);
    return [...new Set([...changed, ...untracked])]
        .filter((file) => !(file in THEME_FILES))
        .sort();
}

const isMain =
    process.argv[1] &&
    path.resolve(process.argv[1]) ===
        path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
    const rootDir = process.cwd();
    const argBase = process.argv.indexOf('--base');
    const base =
        (argBase !== -1 && process.argv[argBase + 1]) ||
        process.env.FIXED_COLOURS_BASE ||
        defaultBase(rootDir);
    const files = changedFiles(rootDir, base);
    const findings = [];
    for (const file of files) {
        findings.push(
            ...findFixedColours(
                file,
                await readFile(path.join(rootDir, file), 'utf8')
            )
        );
    }
    const extra = checkFixedColours(findings);
    const unused = findUnusedExceptions(findings, files);

    if (extra.length > 0) {
        console.error(
            'Fixed colours in changed stylesheets. Read a theme role (var(--app-…)), define a new role in apps/web/src/_theme-palettes.scss, or add an exception with its reason to tools/nx/check-fixed-colours.mjs:'
        );
        for (const { file, line, colour } of extra)
            console.error(`- ${file}:${line} ${colour}`);
        process.exitCode = 1;
    }
    if (unused.length > 0) {
        console.error(
            'Exceptions no longer needed; lower or remove them in tools/nx/check-fixed-colours.mjs:'
        );
        for (const { file, colour, count, used } of unused)
            console.error(
                `- ${file} ${colour} (allowed ${count}, found ${used})`
            );
        process.exitCode = 1;
    }
    if (!process.exitCode) {
        console.log(
            `Checked ${files.length} changed files since ${base.slice(0, 12)}: ${findings.length} fixed colours, all exceptions.`
        );
    }
}
