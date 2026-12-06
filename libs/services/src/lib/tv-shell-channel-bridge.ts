import type {
    ElectronBridgeApi,
    ElectronBridgeRemoteControlStatus,
} from '@iptvnator/shared/interfaces';
import { isTvShellLayout } from './tv-shell-layout';

/** What the live pages use of a remote control: channel up/down, commands, status. */
export type RemoteControlBridge = Pick<
    ElectronBridgeApi,
    'onChannelChange' | 'onRemoteControlCommand' | 'updateRemoteControlStatus'
>;

/** Sent by the Android TV app when Up/Down change the channel inside Media3. */
export const TV_SHELL_CHANNEL_STEP_EVENT = 'iptvnator:android-channel-step';

type ShellWindow = Window & {
    TvShell?: { postMessage(message: string): void };
};

/** "20:00" in the TV's own time, or '' when the guide gave no usable time. */
function clock(value: string | undefined): string {
    const date = value ? new Date(value) : null;
    return date && !Number.isNaN(date.getTime())
        ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : '';
}

/**
 * Media3's channel strip (TV layout): "4. Channel" and "Programme · 20:00–21:00"
 * from the status the live pages keep for a remote control. Null outside a
 * live channel.
 */
export function channelStripText(
    status: ElectronBridgeRemoteControlStatus
): { title: string; programme: string } | null {
    if (!status.isLiveView || !status.channelName) return null;
    const number = status.channelNumber ? `${status.channelNumber}. ` : '';
    const start = clock(status.epgStart);
    const end = clock(status.epgEnd);
    const times = start && end ? `${start}–${end}` : start;
    const programme = [status.epgTitle?.trim(), times]
        .filter(Boolean)
        .join(' · ');
    return {
        title: `${number}${status.channelName}`.slice(0, 200),
        programme: programme.slice(0, 200),
    };
}

/**
 * The Android TV app's remote control for the live pages (TV layout): Media3's
 * Up/Down come in as channel changes, picked exactly as for the desktop remote
 * control, and the pages' status (channel number, name and current programme)
 * goes out to Media3's channel strip. Undefined outside the TV layout.
 */
export function tvShellChannelBridge(
    view: Window | null | undefined = globalThis.window
): RemoteControlBridge | undefined {
    if (!view || !isTvShellLayout(view)) return undefined;
    const shell = view as ShellWindow;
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
        updateRemoteControlStatus: (status) => {
            const strip = channelStripText(status);
            if (!strip) return;
            try {
                shell.TvShell?.postMessage(
                    JSON.stringify(['nativeChannelInfo', strip])
                );
            } catch {
                // A detached document has no bridge left; the strip is only a hint.
            }
        },
    };
}
