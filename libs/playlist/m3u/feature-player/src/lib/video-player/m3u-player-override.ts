import { computed, DOCUMENT, inject, type Signal } from '@angular/core';
import { isTvShellLayout } from '@iptvnator/services';
import { VideoPlayer, type TvPlayerChoice } from '@iptvnator/shared/interfaces';

/** What the M3U page knows when it hands its player view an engine. */
export interface M3uPlayerOverrideInput {
    /** The Android TV app in its TV layout (isTvShellLayout). */
    readonly tvLayout: boolean;
    /** The channel (or its catch-up URL) is DASH. */
    readonly dash: boolean;
    /** Settings → player, the desktop choice (hidden on the TV). */
    readonly desktopPlayer: VideoPlayer | undefined;
    /** Settings → TV player, the TV's own choice (Media3 when missing). */
    readonly tvPlayer: TvPlayerChoice | undefined;
}

/**
 * The engine the M3U page forces on its web player view, or null to let the
 * view pick. On the TV the view follows the TV's own choice (tvPlayer, through
 * TvDefaultPlayer), as on Xtream and Stalker: the desktop `player` is not
 * shown there and must not win. DASH is forced everywhere: ArtPlayer keeps
 * ArtPlayer (it has a Shaka source engine); any other choice plays in HTML5.
 */
export function m3uPlayerOverride(
    input: M3uPlayerOverrideInput
): VideoPlayer | null {
    if (input.dash) {
        const chosen = input.tvLayout ? input.tvPlayer : input.desktopPlayer;
        return chosen === VideoPlayer.ArtPlayer
            ? VideoPlayer.ArtPlayer
            : VideoPlayer.Html5Player;
    }
    if (input.tvLayout) return null;
    return input.desktopPlayer ?? null;
}

/** The M3U page's readings that m3uPlayerOverride needs. */
export interface M3uPlayerOverrideSources {
    /** The active channel (or its catch-up URL) is DASH. */
    readonly dash: () => boolean;
    /** The stored desktop choice; DASH reads it directly, as it always did. */
    readonly storedPlayer: () => VideoPlayer | undefined;
    /** The desktop choice after the page's own player settings. */
    readonly settingsPlayer: () => VideoPlayer | undefined;
    readonly tvPlayer: () => TvPlayerChoice | undefined;
}

/**
 * The engines forced on the live player view (`inline`) and on the movie
 * detail's player (`vod`, never DASH-forced, as before). Call it in an
 * injection context (a field initializer).
 */
export function createM3uPlayerOverrides(sources: M3uPlayerOverrideSources): {
    readonly inline: Signal<VideoPlayer | null>;
    readonly vod: Signal<VideoPlayer | null>;
} {
    const tvLayout = isTvShellLayout(inject(DOCUMENT).defaultView);
    return {
        inline: computed(() => {
            const dash = sources.dash();
            return m3uPlayerOverride({
                tvLayout,
                dash,
                desktopPlayer: dash
                    ? sources.storedPlayer()
                    : sources.settingsPlayer(),
                tvPlayer: sources.tvPlayer(),
            });
        }),
        vod: computed(() =>
            m3uPlayerOverride({
                tvLayout,
                dash: false,
                desktopPlayer: sources.settingsPlayer(),
                tvPlayer: sources.tvPlayer(),
            })
        ),
    };
}
