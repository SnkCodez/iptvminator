import { Theme } from './theme.enum';

export const THEME_PRESETS = [
    { value: Theme.LightTheme, id: 'light', mode: 'light' },
    { value: Theme.DarkTheme, id: 'dark', mode: 'dark' },
    { value: Theme.CreamTheme, id: 'cream', mode: 'light' },
    { value: Theme.MochaTheme, id: 'mocha', mode: 'dark' },
    { value: Theme.NightOwlTheme, id: 'night-owl', mode: 'dark' },
    { value: Theme.BlackOledTheme, id: 'black-oled', mode: 'dark' },
    { value: Theme.HighContrastTheme, id: 'high-contrast', mode: 'dark' },
    { value: Theme.PocketTheme, id: 'pocket', mode: 'light' },
    { value: Theme.NeonTheme, id: 'neon', mode: 'dark' },
    { value: Theme.DungeonTheme, id: 'dungeon', mode: 'dark' },
    { value: Theme.BlaugranaTheme, id: 'blaugrana', mode: 'dark' },
    { value: Theme.PurpleGoldTheme, id: 'purple-gold', mode: 'dark' },
] as const;

/**
 * Presets that bring their own accent combinations: a chosen accent would
 * break them, so it is neither offered nor applied while one is on screen.
 */
const PRESETS_WITHOUT_CHOSEN_ACCENT: ReadonlySet<string> = new Set([
    'pocket',
    'neon',
    'dungeon',
    'blaugrana',
    'purple-gold',
]);

export function themePresetAllowsAccent(id: string): boolean {
    return !PRESETS_WITHOUT_CHOSEN_ACCENT.has(id);
}

export interface ThemePreset {
    readonly value: (typeof THEME_PRESETS)[number]['value'];
    readonly id: (typeof THEME_PRESETS)[number]['id'];
    readonly mode: (typeof THEME_PRESETS)[number]['mode'];
}

export function normalizeTheme(value: unknown): Theme {
    return value === Theme.SystemTheme ||
        THEME_PRESETS.some((preset) => preset.value === value)
        ? (value as Theme)
        : Theme.SystemTheme;
}

export function resolveThemePreset(
    value: unknown,
    systemDark = false
): ThemePreset {
    return (
        THEME_PRESETS.find((preset) => preset.value === value) ??
        THEME_PRESETS[systemDark ? 1 : 0]
    );
}

export type ThemeMode = ThemePreset['mode'];

/**
 * The preset "System" shows while the device uses `mode`: a saved preset of
 * that mode, otherwise the original Light or Dark.
 */
export function normalizeSystemTheme(value: unknown, mode: ThemeMode): Theme {
    const preset = THEME_PRESETS.find(
        (candidate) => candidate.value === value && candidate.mode === mode
    );
    if (preset) return preset.value as Theme;
    return mode === 'dark' ? Theme.DarkTheme : Theme.LightTheme;
}
