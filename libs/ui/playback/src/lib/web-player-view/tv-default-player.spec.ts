import { ElementRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SettingsStore } from '@iptvnator/services';
import {
    VideoPlayer,
    type ResolvedPortalPlayback,
    type TvPlayerChoice,
} from '@iptvnator/shared/interfaces';
import type { AndroidTvPlayback } from './android-tv-playback';
import {
    TV_SHELL_MEDIA3_CLOSED_EVENT,
    TvDefaultPlayer,
    type TvDefaultPlayerHost,
} from './tv-default-player';

type ShellWindow = Window & {
    TvShell?: { postMessage(message: string): void };
    __tvShellTouchLayout?: boolean;
};

const shellWindow = window as ShellWindow;
const PLAYBACK = {
    streamUrl: 'https://stream.example.test/movie/1.mp4',
    title: 'Example movie',
} as unknown as ResolvedPortalPlayback;

/** Media3 in the TV app: `accepts` decides whether `open()` starts a session. */
function fakeAndroidPlayback(accepts = true) {
    /** open: Media3 on screen · back: left with Back · ended: played to the end. */
    const session = signal<
        'open' | 'back' | 'ended' | 'failed' | 'unavailable' | null
    >(null);
    const fake = {
        session,
        opens: 0,
        returnedToWeb: 0,
        canOpen: () => true,
        open: () => {
            fake.opens++;
            if (accepts) session.set('open');
        },
        suspended: () => session() !== null,
        pending: () => session() === 'open',
        ended: () => session() === 'ended',
        failed: () => session() === 'failed',
        unavailable: () => session() === 'unavailable',
        returnToWeb: () => {
            fake.returnedToWeb++;
            session.set(null);
        },
    };
    return fake;
}

function setup(
    options: {
        choice?: TvPlayerChoice;
        accepts?: boolean;
        touchLayout?: boolean;
        bridge?: boolean;
        loaded?: ReturnType<typeof signal<boolean>>;
        live?: boolean;
    } = {}
) {
    const messages: unknown[] = [];
    if (options.bridge !== false) {
        shellWindow.TvShell = {
            postMessage: (message) => messages.push(JSON.parse(message)),
        };
    }
    shellWindow.__tvShellTouchLayout = options.touchLayout;
    const android = fakeAndroidPlayback(options.accepts);
    const sessionKey = signal('movie:1');
    const playback = signal<ResolvedPortalPlayback | null>(PLAYBACK);
    const live = signal(options.live ?? false);
    const surface = document.createElement('div');
    document.body.append(surface);
    const events: string[] = [];
    for (const type of ['tvshell-stop-playback', TV_SHELL_MEDIA3_CLOSED_EVENT])
        surface.addEventListener(type, (event) =>
            events.push(
                `${type}${(event as CustomEvent).detail ? ' ' + JSON.stringify((event as CustomEvent).detail) : ''}`
            )
        );
    TestBed.configureTestingModule({
        providers: [
            { provide: ElementRef, useValue: new ElementRef(surface) },
            {
                provide: SettingsStore,
                useValue: {
                    tvPlayer: signal(options.choice),
                    player: signal(VideoPlayer.VideoJs),
                    settingsLoaded: options.loaded ?? signal(true),
                },
            },
        ],
    });
    const host: TvDefaultPlayerHost = {
        androidPlayback: android as unknown as AndroidTvPlayback,
        resolvedPlayback: playback,
        resolvedIsLive: live,
        playbackSessionKey: sessionKey,
        fullscreenSurface: surface,
        effectiveStartTime: () => 0,
        showCaptions: () => false,
    };
    const tv = TestBed.runInInjectionContext(() => new TvDefaultPlayer(host));
    TestBed.tick();
    return { tv, android, messages, sessionKey, playback, events, live };
}

describe('TvDefaultPlayer', () => {
    afterEach(() => {
        delete shellWindow.TvShell;
        delete shellWindow.__tvShellTouchLayout;
    });

    it('opens the stream in Media3 by default on the TV and keeps the web engine off', () => {
        const { tv, android, messages } = setup();

        expect(tv.choice()).toBe('media3');
        expect(android.opens).toBe(1);
        expect(tv.suspended()).toBe(true);
        expect(tv.player()).toBe(VideoPlayer.Html5Player);
        expect(messages).toEqual([]);
    });

    it('keeps the web engine off before Media3 answers, so the provider sees one connection', () => {
        const { tv, android } = setup({ accepts: true });
        android.session.set(null);

        expect(tv.nativeFirst()).toBe(true);
        expect(tv.suspended()).toBe(true);
    });

    it('plays in HTML with a notice when Media3 refuses the stream at once', () => {
        const { tv, android, messages } = setup({ accepts: false });

        expect(android.opens).toBe(1);
        expect(tv.suspended()).toBe(false);
        expect(tv.player()).toBe(VideoPlayer.Html5Player);
        expect(messages).toEqual([
            ['toast', 'Media3 could not play this; playing it with HTML.'],
        ]);
    });

    it('returns to the web and plays in HTML when Media3 fails', () => {
        const { tv, android, messages } = setup();

        android.session.set('failed');
        TestBed.tick();

        expect(android.returnedToWeb).toBe(1);
        expect(tv.suspended()).toBe(false);
        expect(messages).toHaveLength(1);
        expect(android.opens).toBe(1);
    });

    it('Back in Media3 on a channel: the web player stays off, and OK on it opens Media3 again', () => {
        const { tv, android, events } = setup({ live: true });

        android.session.set('back');
        TestBed.tick();

        expect(events).toEqual([
            'tvshell-stop-playback',
            `${TV_SHELL_MEDIA3_CLOSED_EVENT} {"live":true}`,
        ]);
        expect(android.returnedToWeb).toBe(1);
        expect(tv.suspended()).toBe(true);
        expect(android.opens).toBe(1);

        // tv.js: OK on the stopped channel.
        window.dispatchEvent(new CustomEvent('tvshell-resume-playback'));
        TestBed.tick();
        expect(android.opens).toBe(2);
    });

    it('Back in Media3 on a movie: the web player stays off and tv.js is told to close it', () => {
        const { tv, android, events } = setup();

        android.session.set('back');
        TestBed.tick();

        expect(events.at(-1)).toBe(
            `${TV_SHELL_MEDIA3_CLOSED_EVENT} {"live":false}`
        );
        expect(tv.suspended()).toBe(true);
    });

    it('leaves the end of a movie to the app (series autoplay), without closing it', () => {
        const { android, events } = setup();

        android.session.set('ended');
        TestBed.tick();

        expect(events).toEqual([]);
        expect(android.returnedToWeb).toBe(0);
    });

    it('tries Media3 again for the next stream after a fallback', () => {
        const { android, sessionKey } = setup({ accepts: false });

        sessionKey.set('movie:2');
        TestBed.tick();

        expect(android.opens).toBe(2);
    });

    it('starts nothing until the stored settings arrive, then follows the stored choice', () => {
        const loaded = signal(false);
        const { tv, android } = setup({
            choice: VideoPlayer.Html5Player,
            loaded,
        });

        // Before loading, every setting reads as its default (Media3).
        expect(tv.suspended()).toBe(true);
        expect(android.opens).toBe(0);

        loaded.set(true);
        TestBed.tick();

        expect(android.opens).toBe(0);
        expect(tv.suspended()).toBe(false);
        expect(tv.player()).toBe(VideoPlayer.Html5Player);
    });

    it('uses the chosen web player and never opens Media3 when the TV choice is not Media3', () => {
        const { tv, android } = setup({ choice: VideoPlayer.ArtPlayer });

        expect(android.opens).toBe(0);
        expect(tv.suspended()).toBe(false);
        expect(tv.player()).toBe(VideoPlayer.ArtPlayer);
    });

    it('changes nothing outside the TV layout (PC, browser, phone layout)', () => {
        for (const options of [{ bridge: false }, { touchLayout: true }]) {
            TestBed.resetTestingModule();
            const { tv, android } = setup(options);

            expect(tv.active).toBe(false);
            expect(tv.choice()).toBeNull();
            expect(tv.player()).toBe(VideoPlayer.VideoJs);
            expect(tv.suspended()).toBe(false);
            expect(android.opens).toBe(0);
            delete shellWindow.TvShell;
        }
    });
});
