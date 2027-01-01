import { VideoPlayer } from '@iptvnator/shared/interfaces';
import { m3uPlayerOverride } from './m3u-player-override';

describe('m3uPlayerOverride', () => {
    const desktop = (desktopPlayer: VideoPlayer | undefined, dash = false) =>
        m3uPlayerOverride({
            tvLayout: false,
            dash,
            desktopPlayer,
            tvPlayer: undefined,
        });
    const tv = (
        tvPlayer: Parameters<typeof m3uPlayerOverride>[0]['tvPlayer'],
        dash = false,
        desktopPlayer: VideoPlayer | undefined = VideoPlayer.VideoJs
    ) => m3uPlayerOverride({ tvLayout: true, dash, desktopPlayer, tvPlayer });

    it('keeps the desktop choice on a PC', () => {
        expect(desktop(VideoPlayer.Html5Player)).toBe(VideoPlayer.Html5Player);
        expect(desktop(VideoPlayer.ArtPlayer)).toBe(VideoPlayer.ArtPlayer);
        expect(desktop(VideoPlayer.VideoJs)).toBe(VideoPlayer.VideoJs);
        expect(desktop(undefined)).toBeNull();
    });

    it('lets the TV choice win on the TV: no desktop override', () => {
        for (const choice of [
            'media3',
            VideoPlayer.Html5Player,
            VideoPlayer.ArtPlayer,
            VideoPlayer.VideoJs,
            undefined,
        ] as const) {
            expect(tv(choice)).toBeNull();
        }
        // The hidden desktop choice (Video.js by default) never decides on the TV.
        expect(
            tv(VideoPlayer.Html5Player, false, VideoPlayer.ArtPlayer)
        ).toBeNull();
    });

    it('forces DASH to ArtPlayer or HTML5 from the choice of each runtime', () => {
        expect(desktop(VideoPlayer.ArtPlayer, true)).toBe(
            VideoPlayer.ArtPlayer
        );
        expect(desktop(VideoPlayer.VideoJs, true)).toBe(
            VideoPlayer.Html5Player
        );
        expect(desktop(VideoPlayer.MPV, true)).toBe(VideoPlayer.Html5Player);
        expect(tv(VideoPlayer.ArtPlayer, true, VideoPlayer.VideoJs)).toBe(
            VideoPlayer.ArtPlayer
        );
        expect(tv(VideoPlayer.VideoJs, true, VideoPlayer.ArtPlayer)).toBe(
            VideoPlayer.Html5Player
        );
        expect(tv('media3', true)).toBe(VideoPlayer.Html5Player);
    });
});
