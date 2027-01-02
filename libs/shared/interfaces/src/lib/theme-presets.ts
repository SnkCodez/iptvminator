import { Theme } from './theme.enum';

export type ThemeLayoutId = 'default' | 'pixel' | 'modern';

export const THEME_PRESETS = [
    { value: Theme.LightTheme, id: 'light', mode: 'light', layout: 'default' },
    { value: Theme.DarkTheme, id: 'dark', mode: 'dark', layout: 'default' },
    { value: Theme.CreamTheme, id: 'cream', mode: 'light', layout: 'default' },
    { value: Theme.MochaTheme, id: 'mocha', mode: 'dark', layout: 'default' },
    {
        value: Theme.NightOwlTheme,
        id: 'night-owl',
        mode: 'dark',
        layout: 'default',
    },
    {
        value: Theme.BlackOledTheme,
        id: 'black-oled',
        mode: 'dark',
        layout: 'default',
    },
    {
        value: Theme.HighContrastTheme,
        id: 'high-contrast',
        mode: 'dark',
        layout: 'default',
    },
    { value: Theme.PocketTheme, id: 'pocket', mode: 'light', layout: 'pixel' },
    { value: Theme.NeonTheme, id: 'neon', mode: 'dark', layout: 'modern' },
    { value: Theme.DungeonTheme, id: 'dungeon', mode: 'dark', layout: 'pixel' },
    {
        value: Theme.BlaugranaTheme,
        id: 'blaugrana',
        mode: 'dark',
        layout: 'modern',
    },
    {
        value: Theme.PurpleGoldTheme,
        id: 'purple-gold',
        mode: 'dark',
        layout: 'modern',
    },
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
    readonly layout: ThemeLayoutId;
}

export function resolveThemeLayout(presetId: string): ThemeLayoutId {
    const preset = THEME_PRESETS.find((candidate) => candidate.id === presetId);
    return preset?.layout ?? 'default';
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
