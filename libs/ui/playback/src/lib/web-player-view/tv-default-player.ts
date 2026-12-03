import {
    DOCUMENT,
    Injector,
    computed,
    effect,
    inject,
    signal,
    untracked,
    type Signal,
} from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { isTvShellLayout, SettingsStore } from '@iptvnator/services';
import {
    DEFAULT_TV_PLAYER,
    VideoPlayer,
    type ResolvedPortalPlayback,
    type TvPlayerChoice,
} from '@iptvnator/shared/interfaces';
import type { AndroidTvPlayback } from './android-tv-playback';
import {
    TV_SHELL_STOP_PLAYBACK_EVENT,
    TvShellPlaybackStop,
} from './tv-shell-playback-stop';

/** Told to the TV layer (tv.js) when Back in Media3 returns to the app. */
export const TV_SHELL_MEDIA3_CLOSED_EVENT = 'tvshell-media3-closed';

type TvShellWindow = Window & {
    TvShell?: { postMessage(message: string): void };
};

/** What the web player view gives this helper (all public members of the view). */
export interface TvDefaultPlayerHost {
    readonly androidPlayback: AndroidTvPlayback;
    readonly resolvedPlayback: Signal<ResolvedPortalPlayback | null>;
    readonly resolvedIsLive: Signal<boolean>;
    readonly playbackSessionKey: () => string;
    readonly fullscreenSurface: HTMLElement;
    effectiveStartTime(): number;
    showCaptions(): boolean;
}

/**
 * The Android TV app opens channels, movies and series in the player chosen in
 * Settings → Playback (`tvPlayer`, Media3 by default). With Media3 the web
 * engine is never rendered for that stream, so the provider sees a single
 * connection; when Media3 cannot take the stream (or fails), the stream plays
 * in the HTML player with a short notice. Other runtimes are unaffected.
 */
export class TvDefaultPlayer {
    private readonly window = inject(DOCUMENT).defaultView as TvShellWindow | null;
    private readonly settings = inject(SettingsStore);
    private readonly translate = inject(TranslateService, { optional: true });
    readonly active = isTvShellLayout(this.window);
    /** The stream that fell back to HTML, and the one Media3 was opened for. */
    private readonly fellBack = signal<string | null>(null);
    private readonly opened = signal<string | null>(null);
    /** Back in Media3 stopped this player (tv.js lifts it with OK on the channel). */
    private readonly stopped = signal(false);

    readonly choice = computed<TvPlayerChoice | null>(() =>
        this.active
            ? (this.settings.tvPlayer?.() ?? DEFAULT_TV_PLAYER)
            : null
    );

    /** The web engine on the TV: its own choice, or HTML around Media3. Null elsewhere. */
    readonly webPlayer = computed<VideoPlayer | null>(() => {
        const choice = this.choice();
        if (!choice) return null;
        return choice === 'media3' ? VideoPlayer.Html5Player : choice;
    });

    /** The web player setting in force: the TV's own on the TV, `player` everywhere else. */
    readonly player = computed<VideoPlayer | null>(
        () => this.webPlayer() ?? this.settings.player?.() ?? null
    );

    /** Until the stored settings arrive the choice is unknown: nothing plays yet. */
    private readonly waiting = computed(
        () => this.active && this.settings.settingsLoaded?.() === false
    );

    /** Media3 takes this stream: the web engine must not start loading it. */
    readonly nativeFirst = computed(() => {
        if (this.waiting() || this.stopped() || this.choice() !== 'media3')
            return false;
        const playback = this.host.resolvedPlayback();
        const key = this.host.playbackSessionKey();
        return (
            !!playback &&
            this.fellBack() !== key &&
            this.host.androidPlayback.canOpen(playback)
        );
    });

    /** The web engine stays off while Media3 has the stream or is about to take it. */
    readonly suspended = computed(
        () =>
            this.host.androidPlayback.suspended() ||
            this.nativeFirst() ||
            this.waiting() ||
            this.stopped()
    );

    constructor(private readonly host: TvDefaultPlayerHost) {
        if (!this.active) return;
        const injector = inject(Injector);
        const stop = new TvShellPlaybackStop(host.playbackSessionKey);
        effect(() => this.stopped.set(stop.stopped()), { injector });
        effect(
            () => {
                const media3 = this.host.androidPlayback;
                const back =
                    this.opened() === this.host.playbackSessionKey() &&
                    media3.suspended() &&
                    !media3.pending() &&
                    !media3.failed() &&
                    !media3.unavailable() &&
                    !media3.ended();
                if (back) untracked(() => this.leftMedia3());
            },
            { injector }
        );
        effect(
            () => {
                const key = this.host.playbackSessionKey();
                const playback = this.host.resolvedPlayback();
                if (!this.nativeFirst() || !playback || this.opened() === key)
                    return;
                untracked(() => {
                    this.opened.set(key);
                    this.host.androidPlayback.open(
                        playback,
                        this.host.resolvedIsLive(),
                        this.host.effectiveStartTime(),
                        this.host.showCaptions(),
                        this.host.fullscreenSurface
                    );
                    // Media3 refused it at once (no session): HTML plays it.
                    if (!this.host.androidPlayback.suspended()) this.fallBack(key);
                });
            },
            { injector }
        );
        effect(
            () => {
                const key = this.host.playbackSessionKey();
                const failed =
                    this.host.androidPlayback.failed() ||
                    this.host.androidPlayback.unavailable();
                if (!failed || this.opened() !== key || this.fellBack() === key)
                    return;
                untracked(() => {
                    this.fallBack(key);
                    this.host.androidPlayback.returnToWeb();
                });
            },
            { injector }
        );
    }

    /**
     * Back in Media3 is Back in the app's player: the web player stays off (no
     * second connection), and tv.js closes a movie (focus on Play) or leaves a
     * channel stopped on its entry, where OK opens it in Media3 again.
     */
    private leftMedia3(): void {
        const surface = this.host.fullscreenSurface;
        const event = (type: string, detail?: unknown) =>
            surface.dispatchEvent(
                new CustomEvent(type, { bubbles: true, detail })
            );
        event(TV_SHELL_STOP_PLAYBACK_EVENT);
        // At once, not on the next mirror of the stop: Media3 must not reopen.
        this.stopped.set(true);
        this.opened.set(null);
        this.host.androidPlayback.returnToWeb();
        event(TV_SHELL_MEDIA3_CLOSED_EVENT, { live: this.host.resolvedIsLive() });
    }

    private fallBack(key: string): void {
        this.fellBack.set(key);
        const message =
            this.translate?.instant('PLAYBACK_DIAGNOSTICS.TV_MEDIA3_FALLBACK') ??
            'Media3 could not play this; playing it with HTML.';
        try {
            this.window?.TvShell?.postMessage(JSON.stringify(['toast', message]));
        } catch {
            // A detached document has no bridge left: the stream still plays in HTML.
        }
    }
}
