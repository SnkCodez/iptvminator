import type { ElectronBridgeApi } from '@iptvnator/shared/interfaces';
import { isTvShellLayout } from './tv-shell-layout';

/** What the live pages use of a remote control: channel up/down, commands, status. */
export type RemoteControlBridge = Pick<
    ElectronBridgeApi,
    'onChannelChange' | 'onRemoteControlCommand' | 'updateRemoteControlStatus'
>;

/** Sent by the Android TV app when Up/Down change the channel inside Media3. */
export const TV_SHELL_CHANNEL_STEP_EVENT = 'iptvnator:android-channel-step';

/**
 * The Android TV app's channel up/down (Media3's Up/Down with the TV layout),
 * as the live pages' remote-control bridge: they pick the previous or next
 * channel of the category exactly as for the desktop remote control. Only
 * channel changes come this way; there are no other commands or status.
 * Undefined outside the TV layout.
 */
export function tvShellChannelBridge(
    view: Window | null | undefined = globalThis.window
): RemoteControlBridge | undefined {
    if (!view || !isTvShellLayout(view)) return undefined;
    return {
        onChannelChange: (callback) => {
            const listener = (event: Event) => {
                const direction = (event as CustomEvent).detail?.direction;
                if (direction === 'up' || direction === 'down')
                    callback({ direction });
            };
            view.addEventListener(TV_SHELL_CHANNEL_STEP_EVENT, listener);
            return () =>
                view.removeEventListener(TV_SHELL_CHANNEL_STEP_EVENT, listener);
        },
    };
}
