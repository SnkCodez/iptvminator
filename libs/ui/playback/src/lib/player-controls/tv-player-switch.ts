import { InjectionToken, computed, inject, type Signal } from '@angular/core';

/** A player the current video can move to from the gear panel on the TV. */
export interface TvPlayerSwitchOption {
    /** `media3`, a web engine (`html5`, `artplayer`, `videojs`) or `external`. */
    readonly id: string;
    readonly labelKey: string;
}

/**
 * The gear panel's "Player" group in the Android TV app: move the current
 * video to Media3, a web engine or an external player (a movie or episode
 * continues from the same point). Provided by the web player view on the TV
 * only; elsewhere the panel has no such group.
 */
export interface TvPlayerSwitch {
    readonly options: Signal<readonly TvPlayerSwitchOption[]>;
    /** The id of the player showing the video now. */
    readonly current: Signal<string>;
    choose(id: string): void;
}

export const TV_PLAYER_SWITCH = new InjectionToken<TvPlayerSwitch>(
    'Android TV player switch'
);

/**
 * Whether the gear has an action besides the engine's groups: the TV's
 * "Player" group always, else the handheld external action when available.
 * Call in an injection context.
 */
export function gearExtraAction(
    externalAvailable: Signal<boolean> | undefined
): Signal<boolean> | undefined {
    return inject(TV_PLAYER_SWITCH, { optional: true })
        ? computed(() => true)
        : externalAvailable;
}
