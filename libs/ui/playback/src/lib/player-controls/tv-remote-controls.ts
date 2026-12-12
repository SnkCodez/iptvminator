import { DestroyRef, InjectionToken, inject } from '@angular/core';
import {
    ControlsVisibility,
    HIDE_CONTROLS_DELAY_MS,
} from './controls-visibility';

/**
 * True in the Android TV app's TV layout, where a remote drives the player:
 * the focus always sits on a control, so neither it nor the remote layer's
 * synthetic pointer moves may pin the controls open. They hide
 * {@link TV_REMOTE_HIDE_CONTROLS_DELAY_MS} after the last key instead (with a
 * panel open, paused or loading they still stay). Provided by the web player
 * view; elsewhere absent.
 */
export const TV_REMOTE_CONTROLS = new InjectionToken<boolean>(
    'Android TV remote-driven player controls'
);

export const TV_REMOTE_HIDE_CONTROLS_DELAY_MS = 4000;

/**
 * Sent on the window by the TV's remote layer (tv-shell tv.js): Back on a live
 * channel closes the controls at once, so Up/Down change the channel again.
 */
export const TV_REMOTE_HIDE_CONTROLS_EVENT = 'tvshell-hide-controls';

/** The controls' auto-hide, for a remote on the TV or a pointer/keyboard elsewhere. */
export function injectControlsVisibility(
    canHide: () => boolean
): ControlsVisibility {
    const remote = !!inject(TV_REMOTE_CONTROLS, { optional: true });
    const visibility = new ControlsVisibility(
        canHide,
        remote ? TV_REMOTE_HIDE_CONTROLS_DELAY_MS : HIDE_CONTROLS_DELAY_MS,
        remote
    );
    if (remote && typeof window !== 'undefined') {
        const hide = () => visibility.hide();
        window.addEventListener(TV_REMOTE_HIDE_CONTROLS_EVENT, hide);
        inject(DestroyRef).onDestroy(() =>
            window.removeEventListener(TV_REMOTE_HIDE_CONTROLS_EVENT, hide)
        );
    }
    return visibility;
}
