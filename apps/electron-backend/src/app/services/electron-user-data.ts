import { join } from 'path';

/**
 * Folder under the OS application-data directory (`%APPDATA%` on Windows,
 * `~/Library/Application Support` on macOS, `~/.config` on Linux).
 * iptvminator keeps its own profile there so it never shares settings,
 * IndexedDB or the single-instance lock with the official IPTVnator.
 */
export const IPTVMINATOR_USER_DATA_FOLDER = 'dialio-player';

/**
 * The Electron `userData` directory for this run: the E2E override when one
 * is set, otherwise iptvminator's own folder. Older official releases kept
 * their profile in `electron-backend`; iptvminator deliberately does not
 * adopt it, because writing there would modify the official app's data.
 */
export function resolveElectronUserDataPath(
    appData: string,
    override: string | null
): string {
    return override ?? join(appData, IPTVMINATOR_USER_DATA_FOLDER);
}
