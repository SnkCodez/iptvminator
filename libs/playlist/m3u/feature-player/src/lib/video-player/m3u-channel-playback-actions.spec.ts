import { ChannelActions } from '@iptvnator/m3u-state';
import { Channel } from '@iptvnator/shared/interfaces';
import {
    createM3uChannelPlaybackRequest,
    m3uChannelsForStep,
} from './m3u-channel-playback-actions';

describe('createM3uChannelPlaybackRequest', () => {
    it('marks channel activation as an explicit playback request', () => {
        const channel = {
            id: 'channel-1',
            name: 'Sample TV',
            url: 'http://localhost/live.m3u8',
        } as Channel;

        expect(createM3uChannelPlaybackRequest(channel)).toEqual(
            ChannelActions.setActiveChannel({
                channel,
                startPlayback: true,
            })
        );
    });
});

describe('m3uChannelsForStep', () => {
    const shell = window as Window & { TvShell?: unknown };
    const channel = (id: string, title?: string) =>
        ({ id, group: title ? { title } : undefined }) as Channel;
    const news1 = channel('1', 'News');
    const sport = channel('2', 'Sport');
    const news2 = channel('3', 'News');
    const loose = channel('4');
    const all = [news1, sport, news2, loose];

    afterEach(() => {
        delete shell.TvShell;
    });

    it('stays in the playing group on the TV groups view', () => {
        shell.TvShell = { postMessage: jest.fn() };
        expect(m3uChannelsForStep(all, news1, 'groups')).toEqual([
            news1,
            news2,
        ]);
        expect(m3uChannelsForStep(all, loose, 'groups')).toEqual([loose]);
    });

    it('keeps the whole list in the other views and outside the TV', () => {
        expect(m3uChannelsForStep(all, news1, 'groups')).toBe(all);
        shell.TvShell = { postMessage: jest.fn() };
        expect(m3uChannelsForStep(all, news1, 'all')).toBe(all);
    });
});
