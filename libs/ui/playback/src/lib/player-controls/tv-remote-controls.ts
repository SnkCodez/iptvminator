import { InjectionToken, inject } from '@angular/core';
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

/** The controls' auto-hide, for a remote on the TV or a pointer/keyboard elsewhere. */
export function injectControlsVisibility(
    canHide: () => boolean
): ControlsVisibility {
    const remote = !!inject(TV_REMOTE_CONTROLS, { optional: true });
    return new ControlsVisibility(
        canHide,
        remote ? TV_REMOTE_HIDE_CONTROLS_DELAY_MS : HIDE_CONTROLS_DELAY_MS,
        remote
    );
}
