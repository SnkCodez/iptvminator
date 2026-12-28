/**
 * Controls whose saved value only takes effect after the app restarts,
 * with the label of the row that carries the restart chip.
 */
export const SETTINGS_RESTART_CONTROLS: Readonly<Record<string, string>> = {
    startupWindowMode: 'SETTINGS.STARTUP_WINDOW_MODE',
    embeddedMpvFrameCopy: 'SETTINGS.EMBEDDED_MPV_FRAME_COPY',
};

/**
 * Dotted paths of the leaf values that differ between the form value and
 * the saved one. Nested groups (dashboard rails, TMDB) count per leaf, so a
 * write carries the one switch changed, not the whole group.
 */
export function diffSettingsValues(
    current: unknown,
    saved: unknown,
    path = ''
): string[] {
    if (isPlainObject(current) && isPlainObject(saved)) {
        const keys = new Set([...Object.keys(current), ...Object.keys(saved)]);
        const changed: string[] = [];
        for (const key of keys) {
            changed.push(
                ...diffSettingsValues(
                    current[key],
                    saved[key],
                    path ? `${path}.${key}` : key
                )
            );
        }
        return changed;
    }
    return JSON.stringify(current ?? null) === JSON.stringify(saved ?? null)
        ? []
        : [path];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
