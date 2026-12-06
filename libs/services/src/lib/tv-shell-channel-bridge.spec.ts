import {
    channelStripText,
    TV_SHELL_CHANNEL_STEP_EVENT,
    tvShellChannelBridge,
} from './tv-shell-channel-bridge';

type ShellWindow = Window & {
    TvShell?: { postMessage(message: string): void };
    __tvShellTouchLayout?: boolean;
};

describe('tvShellChannelBridge', () => {
    const shell = window as ShellWindow;
    afterEach(() => {
        delete shell.TvShell;
        delete shell.__tvShellTouchLayout;
    });

    it('is absent outside the Android TV layout', () => {
        expect(tvShellChannelBridge(window)).toBeUndefined();
        shell.TvShell = { postMessage: jest.fn() };
        shell.__tvShellTouchLayout = true;
        expect(tvShellChannelBridge(window)).toBeUndefined();
    });

    it("passes Media3's Up/Down to the live page as channel changes", () => {
        shell.TvShell = { postMessage: jest.fn() };
        const changes: string[] = [];
        const stop = tvShellChannelBridge(window)?.onChannelChange?.(
            ({ direction }) => changes.push(direction)
        );
        window.dispatchEvent(
            new CustomEvent(TV_SHELL_CHANNEL_STEP_EVENT, {
                detail: { direction: 'down' },
            })
        );
        window.dispatchEvent(
            new CustomEvent(TV_SHELL_CHANNEL_STEP_EVENT, {
                detail: { direction: 'sideways' },
            })
        );
        stop?.();
        window.dispatchEvent(
            new CustomEvent(TV_SHELL_CHANNEL_STEP_EVENT, {
                detail: { direction: 'up' },
            })
        );
        expect(changes).toEqual(['down']);
    });

    it("sends the page's live status to Media3's channel strip", () => {
        const postMessage = jest.fn();
        shell.TvShell = { postMessage };
        const bridge = tvShellChannelBridge(window);
        bridge?.updateRemoteControlStatus?.({
            portal: 'xtream',
            isLiveView: true,
            channelName: 'Example News',
            channelNumber: 4,
            epgTitle: 'Morning show',
        });
        bridge?.updateRemoteControlStatus?.({
            portal: 'xtream',
            isLiveView: false,
        });
        expect(postMessage).toHaveBeenCalledTimes(1);
        expect(JSON.parse(postMessage.mock.calls[0][0])).toEqual([
            'nativeChannelInfo',
            { title: '4. Example News', programme: 'Morning show' },
        ]);
    });
});

describe('channelStripText', () => {
    it('adds the programme times when the guide has them', () => {
        const strip = channelStripText({
            portal: 'stalker',
            isLiveView: true,
            channelName: 'Example Sports',
            epgTitle: 'Match',
            epgStart: '2026-12-06T20:00:00',
            epgEnd: '2026-12-06T21:30:00',
        });
        expect(strip?.title).toBe('Example Sports');
        expect(strip?.programme).toMatch(/^Match · \d{1,2}:00.*–.*\d{1,2}:30/);
    });

    it('has no strip without a live channel', () => {
        expect(
            channelStripText({ portal: 'm3u', isLiveView: true })
        ).toBeNull();
    });
});
