import { InjectionToken, inject, type Provider, type Signal } from '@angular/core';
import { ANDROID_EXTERNAL_ACTION } from '../player-controls/android-external-action';
import {
    TV_PLAYER_SWITCH,
    type TvPlayerSwitch,
} from '../player-controls/tv-player-switch';
import { TV_REMOTE_CONTROLS } from '../player-controls/tv-remote-controls';

/** The parts of the web player view its Android providers read. */
export interface WebPlayerViewAndroidHost {
    readonly androidExternalAvailable: Signal<boolean>;
    openAndroidExternal(): void;
    readonly tvDefault: TvPlayerSwitch & { readonly active: boolean };
}

/** Provided by the web player view as itself (`useExisting`). */
export const WEB_PLAYER_VIEW_ANDROID_HOST =
    new InjectionToken<WebPlayerViewAndroidHost>('Web player view (Android)');

/**
 * What the player controls inside the view may use on Android: the handheld
 * app's external player action, and on the TV the gear's "Player" group.
 */
export const WEB_PLAYER_VIEW_ANDROID_PROVIDERS: Provider[] = [
    {
        provide: ANDROID_EXTERNAL_ACTION,
        useFactory: () => {
            const host = inject(WEB_PLAYER_VIEW_ANDROID_HOST);
            return {
                available: host.androidExternalAvailable,
                open: () => host.openAndroidExternal(),
            };
        },
    },
    {
        provide: TV_PLAYER_SWITCH,
        useFactory: () => {
            const { tvDefault } = inject(WEB_PLAYER_VIEW_ANDROID_HOST);
            return tvDefault.active ? tvDefault : null;
        },
    },
    {
        provide: TV_REMOTE_CONTROLS,
        useFactory: () =>
            inject(WEB_PLAYER_VIEW_ANDROID_HOST).tvDefault.active || null,
    },
];
