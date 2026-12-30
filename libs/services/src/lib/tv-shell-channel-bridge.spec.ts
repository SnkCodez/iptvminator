import {
    channelStripText,
    TV_SHELL_CHANNEL_INFO_EVENT,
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

    it('turns Up into the next channel of the page and Down into the previous one', () => {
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
        const up = () =>
            window.dispatchEvent(
                new CustomEvent(TV_SHELL_CHANNEL_STEP_EVENT, {
                    cancelable: true,
                    detail: { direction: 'up' },
                })
            );
        up();
        stop?.();
        up();
        expect(changes).toEqual(['up', 'down']);
    });

    it('answers a probe without changing the channel', () => {
        shell.TvShell = { postMessage: jest.fn() };
        const onChange = jest.fn();
        const probe = () =>
            !window.dispatchEvent(
                new CustomEvent(TV_SHELL_CHANNEL_STEP_EVENT, {
                    cancelable: true,
                    detail: { direction: 'up', probe: true },
                })
            );
        expect(probe()).toBe(false);
        const stop = tvShellChannelBridge(window)?.onChannelChange?.(onChange);
        expect(probe()).toBe(true);
        stop?.();
        expect(probe()).toBe(false);
        expect(onChange).not.toHaveBeenCalled();
    });

    it("sends the page's live status to the web player's strip", () => {
        shell.TvShell = { postMessage: jest.fn() };
        const details: unknown[] = [];
        const listener = (event: Event) =>
            details.push((event as CustomEvent).detail);
        window.addEventListener(TV_SHELL_CHANNEL_INFO_EVENT, listener);
        tvShellChannelBridge(window)?.updateRemoteControlStatus?.({
            portal: 'm3u',
            isLiveView: true,
            channelName: 'Example News',
            channelNumber: 4,
        });
        window.removeEventListener(TV_SHELL_CHANNEL_INFO_EVENT, listener);
        // jsdom resolves no theme variables: the colours are then null.
        expect(details).toEqual([
            {
                name: 'Example News',
                title: '4. Example News',
                programme: '',
                number: 4,
                logo: '',
                initials: 'EN',
                epgTitle: '',
                epgStart: null,
                epgEnd: null,
                colours: null,
            },
        ]);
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
            channelLogo: 'https://logos.example.test/news.png',
            epgTitle: 'Morning show',
            epgStart: '2026-12-06T08:00:00Z',
            epgEnd: '2026-12-06T10:00:00Z',
        });
        bridge?.updateRemoteControlStatus?.({
            portal: 'xtream',
            isLiveView: false,
        });
        expect(postMessage).toHaveBeenCalledTimes(1);
        const [command, card] = JSON.parse(postMessage.mock.calls[0][0]);
        expect(command).toBe('nativeChannelInfo');
        expect(card).toEqual({
            name: 'Example News',
            title: '4. Example News',
            programme: expect.stringMatching(/^Morning show · /),
            number: 4,
            logo: 'https://logos.example.test/news.png',
            initials: 'EN',
            epgTitle: 'Morning show',
            epgStart: Date.UTC(2026, 11, 6, 8),
            epgEnd: Date.UTC(2026, 11, 6, 10),
            colours: null,
        });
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
