import { getPlaybackMediaExtensionFromUrl } from '@iptvnator/playback/util';
import type { ResolvedPortalPlayback } from '@iptvnator/shared/interfaces';
import {
    readStoredSubtitleLanguage,
    readStoredSubtitleStyle,
} from '../player-controls/subtitle-style';

export function isSmoothStreamingPath(pathname: string): boolean {
    return /\.ism[l]?(?:\/|$)/i.test(pathname);
}

export function isHlsManifest(pathname: string, extension: string): boolean {
    // IIS Media Services and Azure Media Services can serve HLS from this path.
    return (
        extension === 'm3u8' ||
        extension === 'm3u' ||
        /\.isml?\/manifest\((?:[^,()]+,)*format=m3u8-aapl(?:-v3)?(?:,[^,()]+)*\)$/i.test(
            pathname
        )
    );
}

/** The app's language as the page shows it (`<html lang>`, kept by the app), or ''. */
export function appUiLanguage(): string {
    const lang =
        typeof document === 'undefined' ? '' : document.documentElement.lang;
    return /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(lang) ? lang : '';
}

export interface NativePlaybackOptions {
    readonly live: boolean;
    readonly startTime: number;
    readonly captions: boolean;
    readonly volume: number;
    readonly audibleVolume: number;
    readonly profile: string;
}

/**
 * What Media3 receives for a stream (`playNative`, and `replaceNative` when a
 * live channel changes inside it): the URL, its headers, how to read it and,
 * for a movie or an episode, only the resume metadata.
 */
export function nativePlaybackPayload(
    playback: ResolvedPortalPlayback,
    options: NativePlaybackOptions
) {
    const { live, profile } = options;
    const extension = getPlaybackMediaExtensionFromUrl(playback.streamUrl);
    const contentInfo = live ? undefined : playback.contentInfo;
    const headers = { ...playback.headers };
    for (const [key, value] of [
        ['user-agent', playback.userAgent],
        ['referer', playback.referer],
        ['origin', playback.origin],
    ] as const) {
        if (value === undefined) continue;
        for (const name of Object.keys(headers)) {
            if (name.toLowerCase() === key) delete headers[name];
        }
        headers[key] = value;
    }
    return {
        url: playback.streamUrl,
        hls: isHlsManifest(
            decodeURIComponent(new URL(playback.streamUrl).pathname),
            extension
        ),
        live,
        startTime: options.startTime,
        headers,
        captions: options.captions,
        // The same subtitle look as the web player's, and the preferred language.
        subtitles: {
            ...readStoredSubtitleStyle(),
            language: readStoredSubtitleLanguage(),
        },
        volume: options.volume,
        audibleVolume: options.audibleVolume,
        // Media3's own texts follow the app, not the TV's Android language.
        uiLanguage: appUiLanguage(),
        // Only resume metadata crosses this bridge alongside the stream request.
        checkpoint: contentInfo && {
            profile,
            playlistId: contentInfo.playlistId,
            contentXtreamId: contentInfo.contentXtreamId,
            contentType: contentInfo.contentType,
            seriesXtreamId: contentInfo.seriesXtreamId,
            seasonNumber: contentInfo.seasonNumber,
            seasonGroup: contentInfo.nativeCheckpointSeasonGroup,
            episodeNumber: contentInfo.episodeNumber,
            activitySessionId: contentInfo.activitySessionId,
            activityIdentity: contentInfo.activityIdentity,
        },
    };
}
