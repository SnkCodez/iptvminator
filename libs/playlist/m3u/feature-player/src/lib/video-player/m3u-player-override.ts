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
