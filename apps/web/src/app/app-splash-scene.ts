import { effect, inject } from '@angular/core';
import { SettingsStore } from '@iptvnator/services';
import {
    normalizeSplashScene,
    SplashScene,
} from '@iptvnator/shared/interfaces';

/**
 * Read by `assets/splash-scene.js` (loaded without defer in index.html, kept
 * without comments: it counts in the startup bytes) before the first frame,
 * while the settings are still loading:
 * docs/architecture/workspace-shell.md#start-screen.
 */
export const SPLASH_SCENE_STORAGE_KEY = 'iptvminator.splashScene';

/** Copy the chosen start screen scene for the next start. */
export function rememberSplashScene(scene: SplashScene | undefined): void {
    try {
        localStorage.setItem(
            SPLASH_SCENE_STORAGE_KEY,
            normalizeSplashScene(scene)
        );
    } catch {
        // Without storage the next start shows Night, the default.
    }
}

/**
 * Keeps the copy in step with the saved choice while Settings › Appearance
 * is open, the only place it changes (backups carry only EPG settings, and
 * «Remove all» removes playlists, not settings). Called from that section,
 * not the app shell, so it stays out of the startup bytes. Until
 * the first load every setting reads as its default, and after a failed load
 * the store holds defaults, not what is on disk: copying then would show the
 * next start a scene that is not the saved one (a saved Day as Night). A
 * save is optimistic: the copy follows the store at once, and a save that
 * then fails leaves it on the unsaved choice, as the running app does.
 * Changes made while an earlier save failure is still reported are not
 * copied.
 */
export function copySplashSceneForNextStart(): void {
    const store = inject(SettingsStore);
    effect(() => {
        if (store.settingsLoaded?.() && !store.storageFailure?.())
            rememberSplashScene(store.splashScene?.());
    });
}
