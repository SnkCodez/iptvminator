import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

// Theme step B: `--app-selection-color` is the accent as a fill. Some presets
// (Blaugrana, Purple and Gold) have a dark accent that falls near 2:1 on their
// own background, so every text, icon, line or ring drawn in the accent reads
// `--app-accent-text` instead; on the presets of today the two are equal.
const ROOT = process.cwd();
const ROOTS = ['apps/web/src', 'libs'];

// Decorative samples that show the accent fill itself, by design.
const ALLOWED = new Set([
    // The theme's own swatch in the accent row is a ring of its fill colour.
    'apps/web/src/app/settings/_theme-picker.scss:box-shadow: inset 0 0 0 5px var(--app-selection-color)',
]);

function styleFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
            return entry.name === 'node_modules' ? [] : styleFiles(path);
        }
        return entry.name.endsWith('.scss') ? [path] : [];
    });
}

/** Declarations (`name: value`) that draw the accent fill as a line or text. */
function accentAsText(source: string): string[] {
    const found: string[] = [];
    // A value runs to `;`, `}` or a top-level `,` / `)` (one entry of a
    // Material overrides map); parentheses nest up to three levels.
    const group = String.raw`\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)`;
    const declaration = new RegExp(
        String.raw`([\w-]+)\s*:\s*((?:[^;{}(),]|${group})+)`,
        'g'
    );
    for (const [, rawName, rawValue] of source.matchAll(declaration)) {
        const name = rawName.toLowerCase();
        const value = rawValue.replace(/\s+/g, ' ').trim();
        if (!value.includes('var(--app-selection-color')) continue;
        // A tint mixes the fill with transparency: still a fill.
        if (/^color-mix\(/.test(value)) continue;
        const fill =
            name === 'background' ||
            name.startsWith('background-') ||
            name === 'accent-color' ||
            name.startsWith('--') ||
            name.startsWith('$') ||
            /container|state-layer|ripple|-bg$/.test(name);
        if (fill) continue;
        const line =
            name === 'color' ||
            name.endsWith('-color') ||
            /^(border|outline|stroke|fill)/.test(name) ||
            (name === 'box-shadow' &&
                /\dpx var\(--app-selection-color/.test(value));
        if (line) found.push(`${name}: ${value}`);
    }
    return found;
}

describe('accent as text', () => {
    it('finds the accent fill used as text in a sample', () => {
        expect(
            accentAsText(`
                .a { color: var(--app-selection-color); }
                .b { border: 1px solid var(--app-selection-color, #2f7bff); }
                .c { background: var(--app-selection-color); }
                .d { background: color-mix(in srgb, var(--app-selection-color) 12%, transparent); }
                .e { box-shadow: inset 0 0 0 2px var(--app-selection-color); }
                .f { @include x((button-color: var(--app-selection-color), container-color: var(--app-selection-color))); }
            `)
        ).toEqual([
            'color: var(--app-selection-color)',
            'border: 1px solid var(--app-selection-color, #2f7bff)',
            'box-shadow: inset 0 0 0 2px var(--app-selection-color)',
            'button-color: var(--app-selection-color)',
        ]);
    });

    it('draws no text, icon, line or ring in the accent fill', () => {
        const offenders = ROOTS.flatMap((root) =>
            styleFiles(resolve(ROOT, root)).flatMap((file) => {
                const path = relative(ROOT, file).split('\\').join('/');
                const source = readFileSync(file, 'utf8')
                    .replace(/\/\*[\s\S]*?\*\//g, '')
                    .replace(/(^|\s)\/\/[^\n]*/g, '$1');
                return accentAsText(source)
                    .map((found) => `${path}:${found}`)
                    .filter((found) => !ALLOWED.has(found));
            })
        );
        expect(offenders).toEqual([]);
    });
});

/** The body of the one rule whose selector line is exactly `selector {`. */
function ruleBody(path: string, selector: string): string {
    const source = readFileSync(resolve(ROOT, path), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\s)\/\/[^\n]*/g, '$1');
    const lines = source.split(/\r?\n/);
    const starts = lines.flatMap((line, index) =>
        line.trim() === `${selector} {` ? [index] : []
    );
    expect({ path, selector, rules: starts.length }).toEqual({
        path,
        selector,
        rules: 1,
    });
    let depth = 0;
    const body: string[] = [];
    for (const line of lines.slice(starts[0])) {
        body.push(line);
        depth += (line.match(/{/g) ?? []).length;
        depth -= (line.match(/}/g) ?? []).length;
        if (depth === 0) break;
    }
    return body.join('\n');
}

// A progress bar's fill is the progress colour, not the accent fill: some
// presets give progress its own colour (Blaugrana and Purple and Gold yellow)
// because their accent fill falls near 2:1. On the presets of today the
// progress colour is the selection colour, so nothing changes there.
// "LIVE" as a bar or a dot takes the live text colour: Blaugrana's grana fill
// is 2.1:1 on its background; elsewhere the two are the same colour.
describe('progress and live fills', () => {
    const MPV =
        'libs/ui/playback/src/lib/embedded-mpv-player/embedded-mpv-player.component.scss';

    it.each([
        '.embedded-mpv-player__slider::-webkit-slider-runnable-track',
        '.embedded-mpv-player__slider::-webkit-slider-thumb',
        '.embedded-mpv-player__slider::-moz-range-progress',
        '.embedded-mpv-player__slider::-moz-range-thumb',
    ])('fills the mpv slider with the progress colour: %s', (selector) => {
        const body = ruleBody(MPV, selector);
        expect(body).toContain('var(--app-progress-color)');
        expect(body).not.toContain('--embedded-mpv-accent');
    });

    it.each([
        [
            'libs/ui/epg/src/lib/epg-list-view/epg-list-view-row/epg-list-view-row.component.scss',
            '.g-now-bar > i',
        ],
        [
            'libs/ui/epg/src/lib/epg-list-view/epg-list-view.component.scss',
            '.cn-bar > i',
        ],
        [
            'libs/ui/epg/src/lib/epg-list-view/epg-list-view.component.scss',
            '.ns-bar > i',
        ],
        [
            'libs/ui/epg/src/lib/epg-timeline/epg-timeline.component.scss',
            '.epg-timeline__summary-bar',
        ],
        [
            'libs/ui/epg/src/lib/epg-guide/epg-guide-now-playing.component.scss',
            '.now-playing__progress',
        ],
    ])(
        'fills the EPG "now" bar with the progress colour: %s %s',
        (path, selector) => {
            const body = ruleBody(path, selector);
            expect(body).toMatch(/background: var\(--app-progress-color\);/);
            expect(body).not.toContain('$accent-cyan');
            expect(body).not.toContain('$accent-blue');
        }
    );

    // The guide's now-playing bar already lies on a soft rail: it stays.
    it('keeps the guide now-playing bar on its card rail', () => {
        const body = ruleBody(
            'libs/ui/epg/src/lib/epg-guide/epg-guide-now-playing.component.scss',
            '.now-playing__progress'
        );
        expect(body).toContain('background: $surface-3;');
    });

    // The bar of each channel in the Live TV list: the progress colour on
    // its own grey rail, which already clears 3:1 in the new presets.
    it('fills the channel list bar with the progress colour on its own rail', () => {
        const path =
            'libs/ui/components/src/lib/channel-list-container/channel-list-item/channel-list-item.component.scss';
        const fill = ruleBody(path, '.epg-progress-fill');
        expect(fill).toContain('background-color: var(--app-progress-color);');
        expect(fill).not.toContain(
            'background-color: var(--app-selection-color)'
        );
        expect(ruleBody(path, '.epg-progress-track')).toContain(
            'background-color: var(--app-progress-track-bg);'
        );
    });

    // Three more bars: the portal grid's "now" bar, the detail hero's watch
    // progress and the download activity bar. Only the fill changes; each
    // keeps its rail, and the hero keeps its --accent-color alias.
    it('fills the portal grid "now" bar with the progress colour', () => {
        const path =
            'libs/portal/shared/ui/src/lib/components/grid-list/grid-list.component.scss';
        const fill = ruleBody(path, '.grid-epg-progress-fill');
        expect(fill).toContain('background: var(--app-progress-color);');
        expect(fill).not.toContain('--app-selection-color');
        expect(ruleBody(path, '.grid-epg-progress-track')).toContain(
            'background: color-mix(in srgb, var(--app-on-surface) 12%, transparent);'
        );
    });

    it('fills the detail hero progress with the progress colour', () => {
        const path =
            'libs/ui/components/src/lib/content-hero/content-hero.component.scss';
        const body = ruleBody(path, '&__progress');
        expect(body).toContain('background: var(--app-progress-color);');
        expect(body).not.toContain('background: var(--accent-color);');
        expect(body).toContain('var(--app-on-surface, #e6e1e5) 18%,');
        expect(readFileSync(resolve(ROOT, path), 'utf8')).toContain(
            '--accent-color: var(--app-selection-color, #78adff);'
        );
    });

    it('fills the download activity bar with the progress colour', () => {
        const path =
            'libs/workspace/shell/feature/src/lib/workspace-shell/components/workspace-shell-header/workspace-shell-header.component.scss';
        const fill = ruleBody(path, '.download-activity-bar__fill');
        expect(fill).toContain('background: var(--app-progress-color);');
        expect(fill).not.toContain('--app-selection-color');
        expect(ruleBody(path, '.download-activity-bar')).toContain(
            'background: color-mix(in srgb, var(--app-on-surface) 8%, transparent);'
        );
    });

    // The rail under the bar: the separator on the presets of today, a soft
    // rail on the step B presets (their separator is a strong border colour).
    it.each([
        [
            'libs/ui/epg/src/lib/epg-list-view/epg-list-view-row/epg-list-view-row.component.scss',
            '.g-now-bar',
        ],
        [
            'libs/ui/epg/src/lib/epg-list-view/epg-list-view.component.scss',
            '.cn-bar',
        ],
        [
            'libs/ui/epg/src/lib/epg-list-view/epg-list-view.component.scss',
            '.ns-bar',
        ],
        [
            'libs/ui/epg/src/lib/epg-timeline/epg-timeline.component.scss',
            '.epg-timeline__summary-bar',
        ],
    ])(
        'lays the EPG "now" bar on the progress rail: %s %s',
        (path, selector) => {
            const body = ruleBody(path, selector);
            expect(body).toContain('background: var(--app-progress-rail);');
            expect(body).not.toContain('var(--app-separator)');
        }
    );

    it.each([
        [
            'libs/workspace/dashboard/feature/src/lib/rails/dashboard-rail.component.scss',
            '.rail__channel-progress',
        ],
        [
            'libs/workspace/dashboard/feature/src/lib/rails/dashboard-hero.component.scss',
            '&--live i',
        ],
        [
            'libs/playlist/shared/ui/src/lib/source-row/source-tile.component.scss',
            "&[data-state='bad']",
        ],
        [
            'libs/workspace/shell/feature/src/lib/workspace-sources-filters-panel/workspace-sources-filters-panel.component.scss',
            "&[data-state='bad']",
        ],
    ])(
        'draws the live bar or dot in the live text colour: %s %s',
        (path, selector) => {
            const body = ruleBody(path, selector);
            expect(body).toMatch(/background: var\(--app-status-live-text[,)]/);
            expect(body).not.toMatch(/var\(--app-status-live[,)]/);
        }
    );
});
