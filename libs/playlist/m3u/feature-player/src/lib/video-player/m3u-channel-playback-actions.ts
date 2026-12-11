import { ChannelActions } from '@iptvnator/m3u-state';
import { isTvShellLayout } from '@iptvnator/services';
import { Channel } from '@iptvnator/shared/interfaces';

export function createM3uChannelPlaybackRequest(channel: Channel) {
    return ChannelActions.setActiveChannel({
        channel,
        startPlayback: true,
    });
}

/**
 * The channels that channel up/down moves through. On the Android TV, the
 * groups view stays inside the playing channel's group; everywhere else it is
 * the whole list.
 */
export function m3uChannelsForStep(
    channels: Channel[],
    active: Channel,
    view: string
): Channel[] {
    if (view !== 'groups' || !isTvShellLayout(globalThis.window))
        return channels;
    const group = active.group?.title ?? '';
    return channels.filter((channel) => (channel.group?.title ?? '') === group);
}
