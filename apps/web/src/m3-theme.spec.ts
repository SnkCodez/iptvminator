import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { THEME_PRESETS } from '@iptvnator/shared/interfaces';

// A custom property that reads another one is resolved where it is declared,
// so a token derived from a per-theme colour has to be declared again inside
// `.dark-theme`; inherited from `html`, it would keep the light value there.
const THEME = readFileSync(
    resolve(process.cwd(), 'apps/web/src/m3-theme.scss'),
    'utf8'
)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/[^\n]*/g, '$1');

// Resolve the compiler from the Angular builder that already owns its version.
const { compileString } = createRequire(
    resolve(process.cwd(), 'node_modules/@angular/build/package.json')
)('sass') as {
    compileString(
        source: string,
        options: { url: URL; loadPaths: string[]; quietDeps: boolean }
    ): { css: string };
};
const compiledThemes = new Map<string, string>();

/** Read actual emitted roles from the mode boundary and preset overrides. */
function themeContexts(preview = false, theme = THEME): Record<string, string> {
    const source = preview ? '@use "app/settings/theme-picker";' : theme;
    let css = compiledThemes.get(source);
    if (!css) {
        css = compileString(source, {
            url: pathToFileURL(
                resolve(process.cwd(), 'apps/web/src/m3-theme.scss')
            ),
            loadPaths: [resolve(process.cwd(), 'node_modules')],
            quietDeps: true,
        }).css.replace(/\/\*[\s\S]*?\*\//g, '');
        compiledThemes.set(source, css);
    }
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    const declarations = (...selectors: string[]) =>
        rules
            .filter(([, ruleSelectors]) =>
                ruleSelectors
                    .split(',')
                    .some((value) => selectors.includes(value.trim()))
            )
            .flatMap(
                ([, , body]) => body.match(/--app-[\w-]+:\s*[^;]+;/g) ?? []
            )
            .join('\n');

    return Object.fromEntries(
        THEME_PRESETS.map(({ id, mode }) => [
            id,
            preview
                ? declarations(`html [data-theme-preview=${id}]`)
                : declarations(
                      mode === 'dark' ? 'html .dark-theme' : 'html',
                      `html [data-app-theme=${id}]`
                  ),
        ])
    );
}

describe('theme context extraction', () => {
    it('keeps decorative previews out of the global theme', () => {
        themeContexts();
        expect(compiledThemes.get(THEME)).not.toContain('[data-theme-preview');
    });

    it('does not invent shared dark roles when the mode stops supplying them', () => {
        const contexts = themeContexts(
            false,
            THEME.replace('@include palettes.dark;', '')
        );
        for (const name of ['dark', 'mocha', 'night-owl', 'black-oled']) {
            expect(contexts[name]).not.toContain('--app-progress-color:');
            expect(contexts[name]).not.toContain('--app-status-success:');
        }
    });
});

describe('m3-theme watch-progress token', () => {
    it('declares --app-progress-color from the selection colour in every preset', () => {
        const contexts = themeContexts();
        const { light, dark } = contexts;
        const progress =
            /--app-progress-color:\s*var\(--app-selection-color\);/;
        const selection = /--app-selection-color:\s*#[0-9a-f]{6};/i;

        for (const context of Object.values(contexts)) {
            expect(context).toMatch(selection);
            expect(context).toMatch(progress);
        }
        expect(light.match(selection)?.[0]).not.toBe(
            dark.match(selection)?.[0]
        );
    });
});

/** WCAG relative luminance of a `#rrggbb` colour. */
function luminance(hex: string): number {
    const [r, g, b] = [1, 3, 5].map((start) => {
        const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
        return channel <= 0.03928
            ? channel / 12.92
            : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
}

/** `top` at `percent`% over an opaque `base`, as color-mix(in srgb) does. */
function mix(top: string, percent: number, base: string): string {
    return `#${[1, 3, 5]
        .map((start) => {
            const over = parseInt(top.slice(start, start + 2), 16);
            const under = parseInt(base.slice(start, start + 2), 16);
            return Math.round((over * percent + under * (100 - percent)) / 100)
                .toString(16)
                .padStart(2, '0');
        })
        .join('')}`;
}

function hexToken(context: string, name: string): string {
    const value = [
        ...context.matchAll(new RegExp(`${name}:\\s*(#[0-9a-f]{6});`, 'gi')),
    ].at(-1)?.[1];
    expect(value).toBeDefined();
    return (value ?? '').toLowerCase();
}

describe('m3-theme focus ring token', () => {
    // The ring sits 2px outside the focused element, on whatever the element
    // sits on: an app surface, or one tinted by the selection colour.
    const surfaces = [
        '--app-shell-bg',
        '--app-rail-bg',
        '--app-header-bg',
        '--app-content-bg',
        '--app-widget-bg',
        '--app-widget-header-bg',
        '--app-card-hover-bg',
    ];

    it('declares a ring with at least 3:1 on every surface in every preset', () => {
        const contexts = themeContexts();

        for (const [theme, context] of Object.entries(contexts)) {
            const ring = hexToken(context, '--app-focus-ring');
            const selection = hexToken(context, '--app-selection-color');
            const strongTint = Number(
                /--app-selection-surface-strong:\s*color-mix\(\s*in srgb,\s*var\(--app-selection-color\)\s*(\d+)%/.exec(
                    context
                )?.[1]
            );
            expect(strongTint).toBeGreaterThan(0);

            for (const surface of surfaces) {
                const base = hexToken(context, surface);
                for (const background of [
                    base,
                    mix(selection, strongTint, base),
                ]) {
                    expect({
                        theme,
                        surface,
                        background,
                        ratio: contrast(ring, background) >= 3,
                    }).toEqual({ theme, surface, background, ratio: true });
                }
            }
        }
    });
});

describe('theme preset text palettes', () => {
    it('limits decorative previews to the seven actual app colors they draw', () => {
        const contexts = themeContexts();
        for (const [name, preview] of Object.entries(themeContexts(true))) {
            const tokens = new Map(
                [
                    ...preview.matchAll(/(--app-[\w-]+):\s*(#[0-9a-f]{6});/gi),
                ].map((match) => [match[1], match[2]])
            );
            expect(tokens.size).toBe(7);
            for (const [token, value] of tokens) {
                expect(value).toBe(hexToken(contexts[name], token));
            }
            expect(preview).not.toContain('var(');
        }
    });

    it('keeps new dark preset text readable over the strongest composited selection tint', () => {
        for (const [name, context] of Object.entries(themeContexts()).filter(
            ([name]) =>
                name === 'night-owl' ||
                name === 'black-oled' ||
                name === 'high-contrast'
        )) {
            const selection = hexToken(context, '--app-selection-color');
            const text = hexToken(context, '--app-selection-text-color');
            const tint = 28;
            for (const surface of [
                '--app-content-bg',
                '--app-widget-bg',
                '--app-card-hover-bg',
            ]) {
                expect({
                    name,
                    surface,
                    readable:
                        contrast(
                            text,
                            mix(selection, tint, hexToken(context, surface))
                        ) >= 4.5,
                }).toEqual({ name, surface, readable: true });
            }
        }
    });
    it('keeps normal text readable on every app surface', () => {
        for (const [name, context] of Object.entries(themeContexts())) {
            for (const surface of [
                '--app-content-bg',
                '--app-widget-bg',
                '--app-widget-header-bg',
                '--app-card-hover-bg',
            ]) {
                for (const text of [
                    '--app-heading-color',
                    '--app-body-color',
                    '--app-muted-color',
                ]) {
                    expect({
                        name,
                        surface,
                        text,
                        readable:
                            contrast(
                                hexToken(context, text),
                                hexToken(context, surface)
                            ) >= 4.5,
                    }).toEqual({ name, surface, text, readable: true });
                }
            }
        }
    });

    // The Settings help text is Material's on-surface at a mode strength
    // (_settings-theme.scss) that a preset may raise with
    // --app-settings-muted-strength; it sits on the card and on its hover.
    it('reads the Settings help text at 4.5:1 on the card and on its hover in every preset', () => {
        const contexts = themeContexts();
        const css = compiledThemes.get(THEME) ?? '';
        const settings = readFileSync(
            resolve(process.cwd(), 'apps/web/src/_settings-theme.scss'),
            'utf8'
        );
        const [lightStrength, darkStrength] = [
            ...settings.matchAll(
                /--settings-muted:\s*color-mix\(\s*in srgb,\s*var\(--mat-sys-on-surface\)\s*(?:var\(--app-settings-muted-strength,\s*)?(\d+)%/g
            ),
        ].map((match) => Number(match[1]));
        expect([lightStrength, darkStrength]).toEqual([64, 68]);
        const onSurface = (selectors: string[]) =>
            [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
                .filter(([, ruleSelectors]) =>
                    ruleSelectors
                        .split(',')
                        .some((value) => selectors.includes(value.trim()))
                )
                .map(([, , body]) =>
                    /--mat-sys-on-surface:\s*([^;]+);/.exec(body)?.[1].trim()
                )
                .filter((value) => value && value !== 'initial')
                .at(-1)
                ?.toLowerCase();

        // System follows Light or Dark and has no palette of its own.
        expect(THEME_PRESETS.length).toBe(12);
        for (const { id, mode } of THEME_PRESETS) {
            const context = contexts[id];
            const text = onSurface([
                mode === 'dark' ? 'html .dark-theme' : 'html',
                `html [data-app-theme=${id}]`,
            ]);
            expect({ id, text }).toEqual({
                id,
                text: expect.stringMatching(/^#[0-9a-f]{6}$/),
            });
            const strength = Number(
                lastToken(context, '--app-settings-muted-strength')?.replace(
                    '%',
                    ''
                ) ?? (mode === 'dark' ? darkStrength : lightStrength)
            );
            // A Settings row hovers with --app-hover-overlay over the card.
            const card = hexToken(context, '--app-widget-bg');
            const overlay = lastToken(context, '--app-hover-overlay') ?? '';
            const rgba =
                /rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)/.exec(overlay);
            const tint =
                /color-mix\(in srgb,\s*(#[0-9a-f]{6}|var\((--[\w-]+)\))\s+([\d.]+)%,\s*transparent\)/.exec(
                    overlay
                );
            const hover = rgba
                ? mix(
                      `#${rgba
                          .slice(1, 4)
                          .map((channel) =>
                              Number(channel).toString(16).padStart(2, '0')
                          )
                          .join('')}`,
                      Number(rgba[4]) * 100,
                      card
                  )
                : tint
                  ? mix(
                        tint[2] ? hexToken(context, tint[2]) : tint[1],
                        Number(tint[3]),
                        card
                    )
                  : undefined;
            expect({ id, hover }).toEqual({ id, hover: expect.any(String) });
            // An info callout tints the card with the selection colour at 6%
            // (--settings-callout-info-bg).
            const callout = mix(
                hexToken(context, '--app-selection-color'),
                6,
                card
            );
            for (const [surface, background] of [
                ['card', card],
                ['hover', hover ?? ''],
                ['callout', callout],
            ]) {
                const ratio = contrast(
                    mix(text ?? '', strength, background),
                    background
                );
                expect({ id, surface, readable: ratio >= 4.5 }).toEqual({
                    id,
                    surface,
                    readable: true,
                });
            }
        }
    });

    it('preserves the existing four presets’ surface and selection colors', () => {
        const contexts = themeContexts();
        expect(
            [
                '--app-shell-bg',
                '--app-content-bg',
                '--app-widget-bg',
                '--app-selection-color',
            ].map((name) => hexToken(contexts['light'], name))
        ).toEqual(['#eef0f3', '#f5f6f8', '#ffffff', '#2f7bff']);
        expect(
            [
                '--app-shell-bg',
                '--app-content-bg',
                '--app-widget-bg',
                '--app-selection-color',
            ].map((name) => hexToken(contexts['dark'], name))
        ).toEqual(['#0d0f12', '#161a22', '#1e2330', '#78adff']);
        for (const [name, colors] of [
            ['cream', ['#e9e1d4', '#f3eee4', '#fcf8f0', '#8a5a3b']],
            ['mocha', ['#171310', '#251f1b', '#302823', '#d5ad89']],
        ] as const) {
            expect(
                [
                    '--app-shell-bg',
                    '--app-content-bg',
                    '--app-widget-bg',
                    '--app-selection-color',
                ].map((token) => hexToken(contexts[name], token))
            ).toEqual(colors);
        }
    });
});

/** The last declaration of `name` in a theme context, as written. */
function lastToken(context: string, name: string): string | undefined {
    return [...context.matchAll(new RegExp(`${name}:\\s*([^;]+);`, 'g'))]
        .at(-1)?.[1]
        .trim()
        .toLowerCase();
}

// Theme step B: five presets with their own colours (SPEC-temas §2).
const NEW_PRESETS = {
    // Background, surface and hover: option 2 of 2026-12-26, a deeper peach.
    pocket: {
        '--app-shell-bg': '#fedcba',
        '--app-content-bg': '#fedcba',
        '--app-widget-bg': '#f7cba5',
        '--app-card-hover-bg': '#e9bf9d',
        '--app-heading-color': '#1b1633',
        '--app-muted-color': '#4b3a7a',
        '--app-selection-color': '#e07aa8',
        '--app-selection-on-color': '#1b1633',
        '--app-accent-text': '#6f4064',
        '--app-selection-text-color': '#6a3d60',
        '--app-focus-ring': '#1b1633',
        '--app-accent-2': '#4b3a7a',
        '--app-accent-3': '#5fd3e6',
    },
    neon: {
        '--app-shell-bg': '#05050a',
        '--app-widget-bg': '#11111c',
        '--app-heading-color': '#f5f5ff',
        '--app-muted-color': '#a6a6cc',
        '--app-selection-color': '#00e5ff',
        '--app-accent-text': '#00e5ff',
        '--app-focus-ring': '#00e5ff',
        '--app-accent-2': '#ff2bd6',
        '--app-accent-3': '#ffe600',
        '--app-cta-bg': '#00e5ff',
        '--app-cta-fg': '#05050a',
        '--app-cta-hover-bg': '#1fe8ff',
        '--app-cta-meta-fg': '#044854',
    },
    dungeon: {
        '--app-shell-bg': '#15171c',
        '--app-widget-bg': '#23262e',
        '--app-heading-color': '#ede6d6',
        '--app-muted-color': '#b3aa96',
        '--app-selection-color': '#f2a33a',
        '--app-accent-text': '#f2a33a',
        '--app-selection-text-color': '#f0c588',
        '--app-list-selected-fg': '#f0c588',
        '--app-focus-ring': '#f2a33a',
        '--app-accent-2': '#3fb68b',
        '--app-accent-3': '#8e7cf0',
    },
    blaugrana: {
        '--app-shell-bg': '#0a1230',
        '--app-content-bg': '#111b42',
        '--app-widget-bg': '#16214f',
        '--app-card-hover-bg': '#1e2b62',
        '--app-heading-color': '#f2f4f8',
        '--app-muted-color': '#a9b4d6',
        '--app-selection-color': '#004d98',
        '--app-selection-on-color': '#ffffff',
        '--app-accent-text': '#6aa6ea',
        '--app-focus-ring': '#edbb00',
        '--app-progress-color': '#edbb00',
        '--app-cta-bg': '#a50044',
        '--app-cta-fg': '#ffffff',
        '--app-cta-hover-bg': '#b01f5a',
        '--app-cta-meta-fg': '#f2d9e3',
        '--app-status-live': '#a50044',
        '--app-status-live-text': '#ff6fa3',
        '--app-separator': '#447cb3',
        '--app-accent-2': '#a50044',
        '--app-accent-3': '#edbb00',
    },
    'purple-gold': {
        '--app-shell-bg': '#120a1e',
        '--app-content-bg': '#1a1029',
        '--app-widget-bg': '#22163a',
        '--app-card-hover-bg': '#2d1f4b',
        '--app-heading-color': '#f4f0fa',
        '--app-muted-color': '#b8adcc',
        '--app-selection-color': '#552583',
        '--app-selection-on-color': '#ffffff',
        '--app-accent-text': '#b58be8',
        '--app-focus-ring': '#fdb927',
        '--app-progress-color': '#fdb927',
        '--app-separator': '#8562a7',
        '--app-accent-2': '#fdb927',
        '--app-cta-bg': '#fdb927',
        '--app-cta-fg': '#120a1e',
        '--app-cta-hover-bg': '#fdc141',
        '--app-cta-meta-fg': '#583f21',
    },
} as const;

describe('theme step B presets', () => {
    it.each(Object.entries(NEW_PRESETS))(
        'declares the approved colours of %s',
        (name, colors) => {
            const context = themeContexts()[name] ?? '';
            for (const [token, value] of Object.entries(colors)) {
                expect({ token, value: lastToken(context, token) }).toEqual({
                    token,
                    value,
                });
            }
        }
    );

    it('draws no card border and a soft tile outline in a new preset, as in Dark, and keeps its separator lines', () => {
        const contexts = themeContexts();
        expect(lastToken(contexts['dark'], '--app-widget-border')).toBe(
            'transparent'
        );
        // Each preset's own line colour, as passed to step-b-roles, and its text.
        const presets: Record<
            keyof typeof NEW_PRESETS,
            { line: string; text: string }
        > = {
            pocket: { line: '#1b1633', text: '#1b1633' },
            neon: { line: '#2b2b45', text: '#f5f5ff' },
            dungeon: { line: '#0a0b0e', text: '#ede6d6' },
            blaugrana: { line: '#447cb3', text: '#f2f4f8' },
            'purple-gold': { line: '#8562a7', text: '#f4f0fa' },
        };
        for (const [name, { line, text }] of Object.entries(presets)) {
            const context = contexts[name];
            expect({
                name,
                border: lastToken(context, '--app-widget-border'),
                // The Home tiles' outline and the panel header lines: the
                // text at 6%, near Dark's white at 5%.
                outline: lastToken(context, '--app-widget-header-border'),
                lines: [
                    '--app-separator',
                    '--app-rail-border',
                    '--app-line-strong',
                ].map((token) => lastToken(context, token)),
            }).toEqual({
                name,
                border: 'transparent',
                outline: `color-mix(in srgb, ${text} 6%, transparent)`,
                lines: [line, line, line],
            });
        }
    });

    it('reads Pocket’s text at 4.5:1 and its progress bar at 3:1 on its background, surface and hover', () => {
        const context = themeContexts()['pocket'];
        for (const surface of [
            '--app-content-bg',
            '--app-widget-bg',
            '--app-card-hover-bg',
        ]) {
            const background = hexToken(context, surface);
            for (const [token, minimum] of [
                ['--app-heading-color', 4.5],
                ['--app-muted-color', 4.5],
                ['--app-accent-text', 4.5],
                ['--app-selection-text-color', 4.5],
                ['--app-progress-color', 3],
            ] as const) {
                expect({
                    surface,
                    background,
                    token,
                    ok: contrast(hexToken(context, token), background) >= minimum,
                }).toEqual({ surface, background, token, ok: true });
            }
        }
    });

    it('keeps the accent as text and the live text on today’s colours in the eight presets of today', () => {
        const today = THEME_PRESETS.filter(({ id }) => !(id in NEW_PRESETS));
        expect(today).toHaveLength(7);
        for (const { id } of today) {
            const context = themeContexts()[id];
            expect({
                id,
                text: lastToken(context, '--app-accent-text'),
                live: lastToken(context, '--app-status-live-text'),
            }).toEqual({
                id,
                text: 'var(--app-selection-color)',
                live: 'var(--app-status-live)',
            });
        }
    });

    it('gives "LIVE" its own text colour only in Blaugrana among the new presets', () => {
        for (const name of Object.keys(NEW_PRESETS)) {
            expect({
                name,
                live: lastToken(
                    themeContexts()[name],
                    '--app-status-live-text'
                ),
            }).toEqual({
                name,
                live:
                    name === 'blaugrana' ? '#ff6fa3' : 'var(--app-status-live)',
            });
        }
    });

    it('draws Blaugrana’s live bars and dots in the light grana at 3:1 on their tracks and surfaces', () => {
        const context = themeContexts()['blaugrana'];
        const live = hexToken(context, '--app-status-live-text');
        const text = hexToken(context, '--app-on-surface');
        const surfaces = Object.fromEntries(
            [
                '--app-shell-bg',
                '--app-content-bg',
                '--app-widget-bg',
                '--app-card-hover-bg',
            ].map((token) => [token, hexToken(context, token)])
        );
        const backgrounds = {
            ...surfaces,
            // dashboard-rail: on-surface 12% over a card, at rest and on hover.
            'rail track on widget': mix(text, 12, surfaces['--app-widget-bg']),
            'rail track on hover': mix(
                text,
                12,
                surfaces['--app-card-hover-bg']
            ),
            // dashboard-hero: on-surface 18% over the hero.
            'hero track on content': mix(
                text,
                18,
                surfaces['--app-content-bg']
            ),
            'hero track on widget': mix(text, 18, surfaces['--app-widget-bg']),
        };
        for (const [where, background] of Object.entries(backgrounds)) {
            expect({
                where,
                ok: contrast(live, background) >= 3,
            }).toEqual({ where, ok: true });
        }
    });

    it('draws the mpv slider progress at 3:1 on its track in a new preset', () => {
        for (const name of Object.keys(NEW_PRESETS)) {
            const context = themeContexts()[name];
            const progress =
                lastToken(context, '--app-progress-color') ===
                'var(--app-selection-color)'
                    ? hexToken(context, '--app-selection-color')
                    : hexToken(context, '--app-progress-color');
            // --embedded-mpv-track: on-surface 28% over the controls' widget.
            const track = mix(
                hexToken(context, '--app-on-surface'),
                28,
                hexToken(context, '--app-widget-bg')
            );
            expect({ name, ok: contrast(progress, track) >= 3 }).toEqual({
                name,
                ok: true,
            });
        }
    });

    it('keeps the progress rail on the separator in the eight presets of today', () => {
        const today = THEME_PRESETS.filter(({ id }) => !(id in NEW_PRESETS));
        expect(today).toHaveLength(7);
        for (const { id } of today) {
            expect({
                id,
                rail: lastToken(themeContexts()[id], '--app-progress-rail'),
            }).toEqual({ id, rail: 'var(--app-separator)' });
        }
    });

    it('draws the EPG progress bar at 3:1 on its soft rail in a new preset', () => {
        for (const name of Object.keys(NEW_PRESETS)) {
            const context = themeContexts()[name];
            const progress =
                lastToken(context, '--app-progress-color') ===
                'var(--app-selection-color)'
                    ? hexToken(context, '--app-selection-color')
                    : hexToken(context, '--app-progress-color');
            // The text at 12% over whatever is under, like the dashboard rail.
            const rail = lastToken(context, '--app-progress-rail') ?? '';
            const soft = rail.match(
                /^color-mix\(in srgb, (#[0-9a-f]{6}) 12%, transparent\)$/
            );
            expect({ name, rail: soft?.[1] }).toEqual({
                name,
                rail: hexToken(context, '--app-on-surface'),
            });
            for (const panel of ['--app-widget-bg', '--app-content-bg']) {
                const track = mix(
                    soft?.[1] ?? '',
                    12,
                    hexToken(context, panel)
                );
                expect({
                    name,
                    panel,
                    ok: contrast(progress, track) >= 3,
                }).toEqual({ name, panel, ok: true });
            }
        }
    });

    it('reads the accent as text at 4.5:1 on every surface of a new preset', () => {
        for (const name of Object.keys(NEW_PRESETS)) {
            const context = themeContexts()[name];
            const text = hexToken(context, '--app-accent-text');
            for (const surface of [
                '--app-shell-bg',
                '--app-content-bg',
                '--app-widget-bg',
                '--app-widget-header-bg',
                '--app-card-hover-bg',
            ]) {
                expect({
                    name,
                    surface,
                    readable: contrast(text, hexToken(context, surface)) >= 4.5,
                }).toEqual({ name, surface, readable: true });
            }
        }
    });

    it('keeps the selection text readable on the strongest tint over every surface of a new preset', () => {
        for (const name of Object.keys(NEW_PRESETS)) {
            const context = themeContexts()[name];
            const selection = hexToken(context, '--app-selection-color');
            const text = hexToken(context, '--app-selection-text-color');
            const tint = Number(
                /--app-selection-surface-strong:\s*color-mix\(\s*in srgb,\s*var\(--app-selection-color\)\s*(\d+)%/.exec(
                    context
                )?.[1]
            );
            for (const surface of [
                '--app-content-bg',
                '--app-widget-bg',
                '--app-card-hover-bg',
            ]) {
                expect({
                    name,
                    surface,
                    readable:
                        contrast(
                            text,
                            mix(selection, tint, hexToken(context, surface))
                        ) >= 4.5,
                }).toEqual({ name, surface, readable: true });
            }
        }
    });

    it('reads the detail button letter and its small text at 4.5:1 on the button and on its hover in a new preset', () => {
        for (const name of Object.keys(NEW_PRESETS)) {
            const context = themeContexts()[name];
            for (const text of ['--app-cta-fg', '--app-cta-meta-fg']) {
                for (const fill of ['--app-cta-bg', '--app-cta-hover-bg']) {
                    expect({
                        name,
                        text,
                        fill,
                        readable:
                            contrast(
                                hexToken(context, text),
                                hexToken(context, fill)
                            ) >= 4.5,
                    }).toEqual({ name, text, fill, readable: true });
                }
            }
        }
    });
});

describe('m3-theme accent boundary', () => {
    it('re-declares Material component colours where a user accent applies', () => {
        // SettingsService sets the accent's primary roles inline on body;
        // component tokens inherited from html would keep the theme's own.
        themeContexts();
        const css = compiledThemes.get(THEME) ?? '';
        const accentRule = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(
            ([, selectors, body]) =>
                selectors.split(',').some((value) => value.trim() === 'body') &&
                body.includes('var(--mat-sys-primary)')
        );
        expect(accentRule).toBeDefined();
    });
});

describe('m3-theme layout tokens', () => {
    function layoutDeclarations(layout: 'pixel' | 'modern'): string {
        themeContexts();
        const css = compiledThemes.get(THEME) ?? '';
        const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
        return rules
            .filter(([, ruleSelectors]) =>
                ruleSelectors
                    .split(',')
                    .some(
                        (value) =>
                            value.trim() === `html [data-app-layout=${layout}]`
                    )
            )
            .flatMap(
                ([, , body]) => body.match(/--app-[\w-]+:\s*[^;]+;/g) ?? []
            )
            .join('\n');
    }

    it('declares the default --app-layout-* geometry tokens on html and body', () => {
        const context = themeContexts()['light'];
        for (const [token, value] of [
            ['--app-layout-rail-width', '60px'],
            ['--app-layout-rail-width-compact', '56px'],
            ['--app-layout-header-height', '56px'],
            ['--app-layout-content-radius', '16px'],
            ['--app-layout-context-width', '300px'],
            ['--app-layout-radius-card', 'var(--app-radius-lg)'],
            ['--app-layout-radius-rail-card', 'var(--app-radius-xl)'],
            ['--app-layout-radius-control', 'var(--app-radius-lg)'],
            ['--app-layout-radius-control-sm', 'var(--app-radius-md)'],
            ['--app-layout-radius-rail-item', 'var(--app-radius-2xl)'],
            ['--app-layout-radius-dialog', 'var(--app-radius-3xl)'],
            ['--app-layout-border-width', '1px'],
            ['--app-layout-card-border-color', 'var(--app-widget-header-border)'],
            ['--app-layout-card-shadow', 'var(--app-widget-shadow)'],
            ['--app-layout-section-gap', '32px'],
            ['--app-layout-heading-font', 'var(--app-font-family)'],
            ['--app-layout-heading-weight', '600'],
            ['--app-layout-overlay-blur', 'blur(6px)'],
            ['--app-layout-control-blur', 'blur(12px)'],
            ['--app-layout-control-blur-sm', 'blur(8px)'],
        ] as const) {
            expect({ token, value: lastToken(context, token) }).toEqual({
                token,
                value,
            });
        }

        // Re-declared on body so theme-dependent tokens resolve against the
        // active preset on body rather than inheriting html's light palette.
        const css = compiledThemes.get(THEME) ?? '';
        const bodyRule = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(
            ([, selectors, body]) =>
                selectors.split(',').some((value) => value.trim() === 'body') &&
                body.includes('--app-layout-card-shadow:') &&
                body.includes('--app-layout-card-border-color:')
        );
        expect(bodyRule).toBeDefined();
    });

    it('declares sharp borders, hard shadows and VT323 headings for pixel layout', () => {
        const pixel = layoutDeclarations('pixel');
        for (const [token, value] of [
            ['--app-layout-content-radius', '0px'],
            ['--app-layout-radius-card', '0px'],
            ['--app-layout-radius-rail-card', '0px'],
            ['--app-layout-radius-control', '0px'],
            ['--app-layout-radius-control-sm', '0px'],
            ['--app-layout-radius-rail-item', '0px'],
            ['--app-layout-radius-dialog', '0px'],
            ['--app-layout-border-width', '2px'],
            ['--app-layout-card-border-color', 'var(--app-muted-color)'],
            ['--app-layout-card-shadow', '4px 4px 0 var(--app-separator)'],
            ['--app-layout-heading-font', 'vt323, var(--app-font-family)'],
            ['--app-layout-heading-weight', '400'],
        ] as const) {
            expect({ token, value: lastToken(pixel, token) }).toEqual({
                token,
                value,
            });
        }
    });

    it('declares soft shadows, rounded geometry and zero backdrop-filter for modern layout', () => {
        const modern = layoutDeclarations('modern');
        for (const [token, value] of [
            ['--app-layout-rail-width', '64px'],
            ['--app-layout-rail-width-compact', '60px'],
            ['--app-layout-header-height', '60px'],
            ['--app-layout-content-radius', '20px'],
            ['--app-layout-context-width', '312px'],
            ['--app-layout-radius-card', 'var(--app-radius-3xl)'],
            ['--app-layout-radius-rail-card', 'var(--app-radius-3xl)'],
            ['--app-layout-radius-control', 'var(--app-radius-2xl)'],
            ['--app-layout-radius-control-sm', 'var(--app-radius-xl)'],
            ['--app-layout-radius-rail-item', 'var(--app-radius-3xl)'],
            ['--app-layout-radius-dialog', 'var(--app-radius-4xl)'],
            ['--app-layout-card-shadow', 'var(--app-elev-2)'],
            ['--app-layout-section-gap', '40px'],
            ['--app-layout-overlay-blur', 'none'],
            ['--app-layout-control-blur', 'none'],
            ['--app-layout-control-blur-sm', 'none'],
        ] as const) {
            expect({ token, value: lastToken(modern, token) }).toEqual({
                token,
                value,
            });
        }
    });

    it('keeps pixel card border and Pocket hard shadow at >= 3:1 contrast on every surface', () => {
        const contexts = themeContexts();
        const surfaces = [
            '--app-content-bg',
            '--app-widget-bg',
            '--app-card-hover-bg',
        ] as const;

        for (const name of ['pocket', 'dungeon'] as const) {
            const context = contexts[name];
            // `--app-layout-card-border-color` resolves to `--app-muted-color` in pixel.
            const border = hexToken(context, '--app-muted-color');
            for (const surface of surfaces) {
                expect({
                    name,
                    surface,
                    ok: contrast(border, hexToken(context, surface)) >= 3,
                }).toEqual({ name, surface, ok: true });
            }
        }

        // In Pocket (light theme), the hard shadow `--app-separator` must also clear 3:1.
        const pocket = contexts['pocket'];
        const shadow = hexToken(pocket, '--app-separator');
        for (const surface of surfaces) {
            expect({
                surface,
                ok: contrast(shadow, hexToken(pocket, surface)) >= 3,
            }).toEqual({ surface, ok: true });
        }
    });
});
