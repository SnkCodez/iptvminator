import { Theme } from './theme.enum';
import {
    normalizeSystemTheme,
    normalizeTheme,
    resolveThemeLayout,
    resolveThemePreset,
    THEME_PRESETS,
    themePresetAllowsAccent,
} from './theme-presets';

describe('theme presets', () => {
    it('keeps the saved theme values stable', () => {
        expect(Theme).toEqual({
            DarkTheme: 'DARK_THEME',
            LightTheme: 'LIGHT_THEME',
            SystemTheme: 'SYSTEM_THEME',
            CreamTheme: 'CREAM_THEME',
            MochaTheme: 'MOCHA_THEME',
            NightOwlTheme: 'NIGHT_OWL_THEME',
            BlackOledTheme: 'BLACK_OLED_THEME',
            HighContrastTheme: 'HIGH_CONTRAST_THEME',
            PocketTheme: 'POCKET_THEME',
            NeonTheme: 'NEON_THEME',
            DungeonTheme: 'DUNGEON_THEME',
            BlaugranaTheme: 'BLAUGRANA_THEME',
            PurpleGoldTheme: 'PURPLE_GOLD_THEME',
        });
    });

    it('lists each concrete preset with its compatibility mode and layout', () => {
        expect(THEME_PRESETS).toEqual([
            {
                value: Theme.LightTheme,
                id: 'light',
                mode: 'light',
                layout: 'default',
            },
            {
                value: Theme.DarkTheme,
                id: 'dark',
                mode: 'dark',
                layout: 'default',
            },
            {
                value: Theme.CreamTheme,
                id: 'cream',
                mode: 'light',
                layout: 'default',
            },
            {
                value: Theme.MochaTheme,
                id: 'mocha',
                mode: 'dark',
                layout: 'default',
            },
            {
                value: 'NIGHT_OWL_THEME',
                id: 'night-owl',
                mode: 'dark',
                layout: 'default',
            },
            {
                value: 'BLACK_OLED_THEME',
                id: 'black-oled',
                mode: 'dark',
                layout: 'default',
            },
            {
                value: 'HIGH_CONTRAST_THEME',
                id: 'high-contrast',
                mode: 'dark',
                layout: 'default',
            },
            {
                value: 'POCKET_THEME',
                id: 'pocket',
                mode: 'light',
                layout: 'pixel',
            },
            {
                value: 'NEON_THEME',
                id: 'neon',
                mode: 'dark',
                layout: 'modern',
            },
            {
                value: 'DUNGEON_THEME',
                id: 'dungeon',
                mode: 'dark',
                layout: 'pixel',
            },
            {
                value: 'BLAUGRANA_THEME',
                id: 'blaugrana',
                mode: 'dark',
                layout: 'modern',
            },
            {
                value: 'PURPLE_GOLD_THEME',
                id: 'purple-gold',
                mode: 'dark',
                layout: 'modern',
            },
        ]);
    });

    it.each([
        ['light', 'default'],
        ['dark', 'default'],
        ['cream', 'default'],
        ['mocha', 'default'],
        ['night-owl', 'default'],
        ['black-oled', 'default'],
        ['high-contrast', 'default'],
        ['pocket', 'pixel'],
        ['dungeon', 'pixel'],
        ['neon', 'modern'],
        ['blaugrana', 'modern'],
        ['purple-gold', 'modern'],
        ['unknown', 'default'],
    ] as const)('resolves %s to layout %s', (id, layout) => {
        expect(resolveThemeLayout(id)).toBe(layout);
    });

    it.each([
        ['light', true],
        ['dark', true],
        ['cream', true],
        ['mocha', true],
        ['night-owl', true],
        ['black-oled', true],
        ['high-contrast', true],
        // The new presets bring their own accent combinations.
        ['pocket', false],
        ['neon', false],
        ['dungeon', false],
        ['blaugrana', false],
        ['purple-gold', false],
    ] as const)('lets %s take a chosen accent: %p', (id, allowed) => {
        expect(themePresetAllowsAccent(id)).toBe(allowed);
    });

    it.each(Object.values(Theme))('preserves the saved value %s', (theme) => {
        expect(normalizeTheme(theme)).toBe(theme);
    });

    it.each([undefined, null, '', 'UNKNOWN_THEME', 1, {}])(
        'normalizes unknown value %p to System',
        (value) => {
            expect(normalizeTheme(value)).toBe(Theme.SystemTheme);
        }
    );

    it.each([
        [Theme.SystemTheme, false, 'light'],
        [Theme.SystemTheme, true, 'dark'],
        ['UNKNOWN_THEME', false, 'light'],
        ['UNKNOWN_THEME', true, 'dark'],
        [Theme.LightTheme, true, 'light'],
        [Theme.DarkTheme, false, 'dark'],
        ['CREAM_THEME', true, 'cream'],
        ['MOCHA_THEME', false, 'mocha'],
        ['NIGHT_OWL_THEME', false, 'night-owl'],
        ['NIGHT_OWL_THEME', true, 'night-owl'],
        ['BLACK_OLED_THEME', false, 'black-oled'],
        ['BLACK_OLED_THEME', true, 'black-oled'],
    ])('resolves %p with system dark %p to %s', (value, systemDark, id) => {
        expect(resolveThemePreset(value, systemDark as boolean).id).toBe(id);
    });

    it('defaults System to the light preset when no OS preference exists', () => {
        expect(resolveThemePreset(Theme.SystemTheme)).toBe(THEME_PRESETS[0]);
    });
});

describe('system theme pair', () => {
    it.each([
        [Theme.CreamTheme, 'light', Theme.CreamTheme],
        [Theme.PocketTheme, 'light', Theme.PocketTheme],
        [Theme.BlaugranaTheme, 'dark', Theme.BlaugranaTheme],
        [Theme.PocketTheme, 'dark', Theme.DarkTheme],
        [Theme.BlackOledTheme, 'dark', Theme.BlackOledTheme],
        // A preset of the other mode, System itself or junk falls back.
        [Theme.MochaTheme, 'light', Theme.LightTheme],
        [Theme.CreamTheme, 'dark', Theme.DarkTheme],
        [Theme.SystemTheme, 'dark', Theme.DarkTheme],
        [undefined, 'light', Theme.LightTheme],
        ['NOPE', 'dark', Theme.DarkTheme],
    ] as const)('normalizes %p for %s mode to %p', (value, mode, expected) => {
        expect(normalizeSystemTheme(value, mode)).toBe(expected);
    });
});
