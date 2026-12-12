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
import type {
    TvPlayerSwitch,
    TvPlayerSwitchOption,
} from '../player-controls/tv-player-switch';
import type { AndroidTvExternalPlayback } from './android-tv-external-playback';
import type { AndroidTvPlayback } from './android-tv-playback';
import { flushTvShellPageOnChannelStep } from './tv-shell-page-flush';
import {
    TV_SHELL_STOP_PLAYBACK_EVENT,
    TvShellPlaybackStop,
} from './tv-shell-playback-stop';

/** Told to the TV layer (tv.js) when the app leaves the player for Media3's Back or an external player. */
export const TV_SHELL_MEDIA3_CLOSED_EVENT = 'tvshell-media3-closed';

type TvShellWindow = Window & {
    TvShell?: { postMessage(message: string): void };
};

const WEB_ENGINES: readonly TvPlayerSwitchOption[] = [
    { id: VideoPlayer.Html5Player, labelKey: 'SETTINGS.PLAYER_HTML5' },
    { id: VideoPlayer.ArtPlayer, labelKey: 'SETTINGS.PLAYER_ARTPLAYER' },
    { id: VideoPlayer.VideoJs, labelKey: 'SETTINGS.PLAYER_VIDEOJS' },
];
const MEDIA3: TvPlayerSwitchOption = {
    id: 'media3',
    labelKey: 'SETTINGS.PLAYER_MEDIA3',
};
const EXTERNAL: TvPlayerSwitchOption = {
    id: 'external',
    labelKey: 'SETTINGS.ANDROID_EXTERNAL_PLAYER',
};

/** What the web player view gives this helper (all public members of the view). */
export interface TvDefaultPlayerHost {
    readonly androidPlayback: AndroidTvPlayback;
    readonly androidExternal: AndroidTvExternalPlayback;
    readonly resolvedPlayback: Signal<ResolvedPortalPlayback | null>;
    readonly resolvedIsLive: Signal<boolean>;
    readonly playbackSessionKey: () => string;
    readonly fullscreenSurface: HTMLElement;
    readonly selectedPlayer: Signal<VideoPlayer>;
    effectiveStartTime(): number;
    showCaptions(): boolean;
}

/**
 * The Android TV app opens channels, movies and series in the player chosen in
 * Settings → Playback (`tvPlayer`, Media3 by default). With Media3 the web
 * engine is never rendered for that stream, so the provider sees a single
 * connection; when Media3 cannot take the stream (or fails), the stream plays
 * in the HTML player with a short notice. The gear panel's "Player" group
 * (TvPlayerSwitch) moves the current video between Media3, the web engines and
 * an external player. Other runtimes are unaffected.
 */
export class TvDefaultPlayer implements TvPlayerSwitch {
    private readonly window = inject(DOCUMENT).defaultView as TvShellWindow | null;
    private readonly settings = inject(SettingsStore);
    private readonly translate = inject(TranslateService, { optional: true });
    readonly active = isTvShellLayout(this.window);
    /** The stream that plays on the web (a fallback or a choice), and the one Media3 has open. */
    private readonly webKey = signal<string | null>(null);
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

    /** The web engine picked from a "Player" menu for one stream. */
    private readonly picked = signal<{ key: string; player: VideoPlayer } | null>(
        null
    );

    /** The web player in force: the TV's pick or its own choice on the TV, `player` everywhere else. */
    readonly player = computed<VideoPlayer | null>(() => {
        const picked = this.picked();
        if (picked && picked.key === this.host.playbackSessionKey())
            return picked.player;
        return this.webPlayer() ?? this.settings.player?.() ?? null;
    });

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
            this.webKey() !== key &&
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

    /** The gear's "Player" group: Media3 when it can take the stream, the web engines, external. */
    readonly options = computed<readonly TvPlayerSwitchOption[]>(() => {
        const playback = this.host.resolvedPlayback();
        return [
            ...(playback && this.host.androidPlayback.canOpen(playback)
                ? [MEDIA3]
                : []),
            ...WEB_ENGINES,
            ...(this.host.androidExternal.available() ? [EXTERNAL] : []),
        ];
    });

    readonly current = computed(() =>
        this.host.androidPlayback.pending()
            ? MEDIA3.id
            : this.host.selectedPlayer()
    );

    constructor(private readonly host: TvDefaultPlayerHost) {
        if (!this.active) return;
        const injector = inject(Injector);
        // Behind Media3 this page is hidden: its work after Up/Down runs at once.
        flushTvShellPageOnChannelStep(this.window);
        const stop = new TvShellPlaybackStop(host.playbackSessionKey);
        const media3 = host.androidPlayback;
        // Up/Down in Media3 change the live channel: the same Media3 plays the next one.
        media3.liveReplacement = () =>
            untracked(() =>
                this.choice() === MEDIA3.id && this.host.resolvedIsLive()
                    ? this.host.resolvedPlayback()
                    : null
            );
        const each = (run: () => void) => effect(run, { injector });
        each(() => this.stopped.set(stop.stopped()));
        // Media3 closed for this stream: a failure, a switch, or Back.
        each(() => {
            const key = this.host.playbackSessionKey();
            if (this.opened() !== key || !media3.suspended() || media3.pending())
                return;
            const failed = media3.failed() || media3.unavailable();
            const target = media3.switchTo();
            if (!failed && !target && media3.ended()) return;
            untracked(() => {
                this.opened.set(null);
                // A player picked in Media3 (also on its error screen) wins.
                if (target) this.switchFromMedia3(key, target);
                else if (failed) this.fallBack(key);
                else this.leave(true);
            });
        });
        each(() => {
            const key = this.host.playbackSessionKey();
            const playback = this.host.resolvedPlayback();
            if (!this.nativeFirst() || !playback || this.opened() === key)
                return;
            untracked(() => this.openMedia3(key, playback));
        });
    }

    choose(id: string): void {
        if (!this.active || id === this.current()) return;
        const key = this.host.playbackSessionKey();
        const playback = this.host.resolvedPlayback();
        if (id === MEDIA3.id) {
            if (playback && this.host.androidPlayback.canOpen(playback))
                this.openMedia3(key, playback);
        } else if (id === EXTERNAL.id) {
            this.toExternal();
        } else {
            this.pickWebEngine(key, id);
        }
    }

    /** The view swaps the engine (the old one is destroyed first); a movie resumes where it was. */
    private pickWebEngine(key: string, id: string): void {
        const engine = WEB_ENGINES.find((option) => option.id === id);
        this.webKey.set(key);
        if (engine) this.picked.set({ key, player: engine.id as VideoPlayer });
    }

    private openMedia3(key: string, playback: ResolvedPortalPlayback): void {
        this.opened.set(key);
        this.host.androidPlayback.open(
            playback,
            this.host.resolvedIsLive(),
            this.host.effectiveStartTime(),
            this.host.showCaptions(),
            this.host.fullscreenSurface
        );
        // Media3 refused it at once (no session): HTML plays it.
        if (!this.host.androidPlayback.suspended()) {
            this.opened.set(null);
            this.fallBack(key);
        }
    }

    /** Media3's "Player" menu: the web engine (from the same point) or an external player. */
    private switchFromMedia3(key: string, target: string): void {
        if (target === EXTERNAL.id) {
            this.toExternal();
            return;
        }
        this.pickWebEngine(key, target);
        this.host.androidPlayback.returnToWeb();
    }

    /** The external app takes the stream: this player lets go of it first. */
    private toExternal(): void {
        if (!this.host.androidExternal.available()) return;
        this.leave(this.host.androidPlayback.suspended());
        this.host.androidExternal.choose();
    }

    /**
     * Back in Media3 is Back in the app's player (and an external player
     * replaces it): the web player stays off (no second connection), and tv.js
     * closes a movie (focus on Play) or leaves a channel stopped on its entry,
     * where OK opens it again.
     */
    private leave(fromMedia3: boolean): void {
        const surface = this.host.fullscreenSurface;
        const event = (type: string, detail?: unknown) =>
            surface.dispatchEvent(
                new CustomEvent(type, { bubbles: true, detail })
            );
        event(TV_SHELL_STOP_PLAYBACK_EVENT);
        // At once, not on the next mirror of the stop: Media3 must not reopen.
        this.stopped.set(true);
        this.opened.set(null);
        if (fromMedia3) this.host.androidPlayback.returnToWeb();
        event(TV_SHELL_MEDIA3_CLOSED_EVENT, { live: this.host.resolvedIsLive() });
    }

    private fallBack(key: string): void {
        this.webKey.set(key);
        this.host.androidPlayback.returnToWeb();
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
