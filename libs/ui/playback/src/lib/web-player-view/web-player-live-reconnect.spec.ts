import { Component, Injector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
    PlaybackDiagnosticCode,
    PlaybackDiagnosticSource,
    type PlaybackDiagnostic,
} from '@iptvnator/playback/util';
import {
    liveReconnectRetries,
    WebPlayerLiveReconnect,
} from './web-player-live-reconnect';

@Component({ template: '' })
class Host {}

const cut: PlaybackDiagnostic = {
    code: PlaybackDiagnosticCode.NetworkError,
    source: PlaybackDiagnosticSource.MpegTs,
    sourceUrl: '',
    container: 'ts',
    player: 'html5',
    audioCodecs: [],
    videoCodecs: [],
};
const http = (httpStatus: number): PlaybackDiagnostic => ({
    ...cut,
    httpStatus,
});

describe('Live reconnect on the TV web player', () => {
    const sessionKey = signal('playlist-a/channel-1');
    const enabled = signal(true);
    const live = signal(true);
    let reloads: number;
    let notices: boolean[];
    let controller: WebPlayerLiveReconnect;
    let fixture: ReturnType<typeof TestBed.createComponent<Host>>;

    beforeEach(() => {
        jest.useFakeTimers();
        sessionKey.set('playlist-a/channel-1');
        enabled.set(true);
        live.set(true);
        reloads = 0;
        notices = [];
        fixture = TestBed.createComponent(Host);
        controller = new WebPlayerLiveReconnect({
            enabled,
            isLive: live,
            sessionKey,
            reload: () => reloads++,
            notify: (on) => notices.push(on),
            injector: fixture.debugElement.injector.get(Injector),
        });
        fixture.detectChanges();
    });
    afterEach(() => {
        controller.destroy();
        fixture.destroy();
        jest.useRealTimers();
    });

    it('retries a cut channel three times, 1 s, 2 s and 4 s apart, then gives up', () => {
        controller.started();
        expect(controller.tryReconnect(cut)).toBe(true);
        expect(controller.pending()).toBe(true);
        expect(notices).toEqual([true]);
        jest.advanceTimersByTime(999);
        expect(reloads).toBe(0);
        jest.advanceTimersByTime(1);
        expect(reloads).toBe(1);
        expect(controller.pending()).toBe(false);

        expect(controller.tryReconnect(cut)).toBe(true);
        jest.advanceTimersByTime(1999);
        expect(reloads).toBe(1);
        jest.advanceTimersByTime(1);
        expect(reloads).toBe(2);

        expect(controller.tryReconnect(cut)).toBe(true);
        jest.advanceTimersByTime(4000);
        expect(reloads).toBe(3);

        expect(controller.tryReconnect(cut)).toBe(false);
        expect(controller.pending()).toBe(false);
        expect(notices.at(-1)).toBe(false);
    });

    it('stays unmounted while it waits: the old connection is closed before the next one', () => {
        controller.started();
        controller.tryReconnect(cut);
        jest.advanceTimersByTime(500);
        expect(controller.pending()).toBe(true);
        expect(reloads).toBe(0);
    });

    it('after a cut retries 403, 429, 509 and 5xx, but not 401 or 404', () => {
        for (const status of [403, 429, 509, 500]) {
            expect(liveReconnectRetries(http(status), true)).toBe(true);
        }
        for (const status of [401, 404, 400]) {
            expect(liveReconnectRetries(http(status), true)).toBe(false);
        }
    });

    it('never retries a channel that never started: any error shows at once', () => {
        for (const status of [401, 403, 404, 429, 500, 503]) {
            expect(controller.tryReconnect(http(status))).toBe(false);
        }
        expect(controller.tryReconnect(cut)).toBe(false);
        expect(liveReconnectRetries(cut, false)).toBe(false);
        expect(controller.pending()).toBe(false);
        expect(reloads).toBe(0);
    });

    it('never retries decoder, format or access errors', () => {
        controller.started();
        for (const code of [
            PlaybackDiagnosticCode.MediaDecodeError,
            PlaybackDiagnosticCode.UnsupportedCodec,
            PlaybackDiagnosticCode.UnsupportedContainer,
            PlaybackDiagnosticCode.BrowserAccessError,
            PlaybackDiagnosticCode.DrmOrEncryption,
        ]) {
            expect(controller.tryReconnect({ ...cut, code })).toBe(false);
        }
    });

    it('starts the count again after 30 s seen well', () => {
        controller.started();
        controller.tryReconnect(cut);
        jest.advanceTimersByTime(1000);
        controller.tryReconnect(cut);
        jest.advanceTimersByTime(2000);
        controller.started();
        jest.advanceTimersByTime(30_000);
        expect(controller.tryReconnect(cut)).toBe(true);
        jest.advanceTimersByTime(999);
        expect(reloads).toBe(2);
        jest.advanceTimersByTime(1);
        expect(reloads).toBe(3);
    });

    it('drops a waiting attempt when the channel changes', () => {
        controller.started();
        controller.tryReconnect(cut);
        sessionKey.set('playlist-a/channel-2');
        fixture.detectChanges();
        expect(controller.pending()).toBe(false);
        jest.advanceTimersByTime(5000);
        expect(reloads).toBe(0);
        expect(controller.tryReconnect(http(403))).toBe(false);
    });

    it('drops a waiting attempt when the player closes (Back)', () => {
        controller.started();
        controller.tryReconnect(cut);
        controller.destroy();
        jest.advanceTimersByTime(5000);
        expect(reloads).toBe(0);
    });

    it('does nothing outside the TV layout or for movies', () => {
        controller.started();
        enabled.set(false);
        expect(controller.tryReconnect(cut)).toBe(false);
        enabled.set(true);
        live.set(false);
        expect(controller.tryReconnect(cut)).toBe(false);
    });
});
