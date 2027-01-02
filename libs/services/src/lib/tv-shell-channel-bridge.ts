import type {
    ElectronBridgeApi,
    ElectronBridgeRemoteControlStatus,
} from '@iptvnator/shared/interfaces';
import {
    tvShellChannelCard,
    tvShellChannelCardColours,
} from './tv-shell-channel-card';
import { isTvShellLayout } from './tv-shell-layout';

/** What the live pages use of a remote control: channel up/down, commands, status. */
export type RemoteControlBridge = Pick<
    ElectronBridgeApi,
    'onChannelChange' | 'onRemoteControlCommand' | 'updateRemoteControlStatus'
>;

/**
 * Up/Down on a live channel, from Media3 or from the TV layer (tv.js, web
 * player in fullscreen): `{ direction: 'up' | 'down' }`. A live page cancels
 * it; with `probe: true` it only answers that it would change the channel.
 */
export const TV_SHELL_CHANNEL_STEP_EVENT = 'iptvnator:android-channel-step';
/**
 * The live channel and its programme, for tv.js's channel card: a
 * `TvShellChannelCard` (`{ name, title, programme, number, logo, … }`).
 */
export const TV_SHELL_CHANNEL_INFO_EVENT = 'iptvnator:tv-channel-info';
/**
 * Back on a live channel, from the web player in fullscreen or from Media3
 * (tv.js): the channel is over, and the live page goes back to its list.
 */
export const TV_SHELL_LEAVE_CHANNEL_EVENT = 'tvshell-leave-channel';

/**
 * The Android TV app (TV layout) left the playing live channel: the live page
 * lets it go, so it shows its list again without the player and its guide.
 * Returns the unsubscribe; a no-op elsewhere.
 */
export function onTvShellLeaveChannel(
    leave: () => void,
    view: Window | null | undefined = globalThis.window
): () => void {
    if (!view || !isTvShellLayout(view)) return () => undefined;
    view.addEventListener(TV_SHELL_LEAVE_CHANNEL_EVENT, leave);
    return () => view.removeEventListener(TV_SHELL_LEAVE_CHANNEL_EVENT, leave);
}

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
 * The Android TV app's remote control for the live pages (TV layout): Up/Down
 * in the player come in as channel changes, picked from the same list as for
 * the desktop remote control but as on a TV: Up is the next channel (the pages'
 * `down`), Down the previous one. The pages' status (channel number, name and
 * current programme) goes out to the channel strips of Media3 and of tv.js.
 * Undefined outside the TV layout.
 */
export function tvShellChannelBridge(
    view: Window | null | undefined = globalThis.window
): RemoteControlBridge | undefined {
    if (!view || !isTvShellLayout(view)) return undefined;
    const shell = view as ShellWindow;
    return {
        onChannelChange: (callback) => {
            const listener = (event: Event) => {
                const { direction, probe } =
                    (event as CustomEvent).detail ?? {};
                if (direction !== 'up' && direction !== 'down') return;
                event.preventDefault();
                if (!probe)
                    callback({ direction: direction === 'up' ? 'down' : 'up' });
            };
            view.addEventListener(TV_SHELL_CHANNEL_STEP_EVENT, listener);
            return () =>
                view.removeEventListener(TV_SHELL_CHANNEL_STEP_EVENT, listener);
        },
        updateRemoteControlStatus: (status) => {
            const strip = channelStripText(status);
            if (!strip) return;
            // The channel card of tv.js and Media3 (banner L2): tv-shell-channel-card.ts.
            const card = tvShellChannelCard(
                status,
                strip,
                tvShellChannelCardColours(view.document?.body)
            );
            view.dispatchEvent(
                new CustomEvent(TV_SHELL_CHANNEL_INFO_EVENT, { detail: card })
            );
            try {
                shell.TvShell?.postMessage(
                    JSON.stringify(['nativeChannelInfo', card])
                );
            } catch {
                // A detached document has no bridge left; the strip is only a hint.
            }
        },
    };
}
