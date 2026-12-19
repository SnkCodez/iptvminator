import {
    effect,
    signal,
    untracked,
    type Injector,
    type Signal,
} from '@angular/core';
import {
    PlaybackDiagnosticCode,
    type PlaybackDiagnostic,
} from '@iptvnator/playback/util';

/** Told to the TV layer (tv.js): a live channel is reconnecting (the ring) or not. */
export const TV_SHELL_LIVE_RECONNECT_EVENT = 'tvshell-live-reconnect';

/** tv.js shows the loading ring while it waits and logs the attempt (no address or name). */
export function notifyTvShellLiveReconnect(
    reconnecting: boolean,
    attempt: number
): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
        new CustomEvent(TV_SHELL_LIVE_RECONNECT_EVENT, {
            detail: {
                reconnecting,
                attempt,
                of: LIVE_RECONNECT_WAITS_MS.length,
            },
        })
    );
}

/** Same rules as the Android app's Media3 player (LiveReconnect.java). */
export const LIVE_RECONNECT_WAITS_MS = [1000, 2000, 4000] as const;
export const LIVE_RECONNECT_STABLE_MS = 30_000;

/**
 * Only after a cut (the channel had played): a channel that never started shows its error at
 * once, whatever it is. After a cut, network trouble (no answer, a server error 5xx) is retried,
 * and 403 and 429 too: many single-connection providers answer so while they free the old
 * connection. 401 and 404 never are, nor decoder, format, access or DRM errors.
 */
export function liveReconnectRetries(
    issue: PlaybackDiagnostic,
    afterCut: boolean
): boolean {
    if (!afterCut || issue.code !== PlaybackDiagnosticCode.NetworkError)
        return false;
    const status = issue.httpStatus;
    if (!status) return true;
    if (status >= 500) return true;
    return status === 403 || status === 429;
}

/**
 * The TV's web player opens a live channel that stops by itself again, quietly: three attempts,
 * 1 s, 2 s and 4 s apart, and the error panel only if all fail. While it waits the engine is
 * unmounted (`pending`), so the old provider connection is closed before the next one opens.
 * 30 s after a start the count begins again; a new channel or leaving drops a waiting attempt.
 */
export class WebPlayerLiveReconnect {
    private readonly pendingState = signal(false);
    readonly pending = this.pendingState.asReadonly();
    private attempts = 0;
    private played = false;
    private startedAt: number | null = null;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private destroyed = false;
    private key = '';

    constructor(
        private readonly deps: {
            enabled: () => boolean;
            isLive: () => boolean;
            sessionKey: Signal<string>;
            reload: () => void;
            notify: (reconnecting: boolean, attempt: number) => void;
            injector: Injector;
        }
    ) {
        effect(
            () => {
                const key = this.deps.sessionKey();
                untracked(() => this.sync(key));
            },
            { injector: this.deps.injector }
        );
    }

    /** The picture started (the first time or after an attempt). */
    started(): void {
        const reconnecting = this.attempts > 0 && this.startedAt === null;
        this.played = true;
        this.startedAt = Date.now();
        if (reconnecting) this.deps.notify(false, this.attempts);
    }

    /** True when the issue is handled by a quiet attempt instead of the error panel. */
    tryReconnect(issue: PlaybackDiagnostic): boolean {
        if (this.destroyed || !this.deps.enabled() || !this.deps.isLive())
            return false;
        const now = Date.now();
        if (
            this.startedAt !== null &&
            now - this.startedAt >= LIVE_RECONNECT_STABLE_MS
        )
            this.attempts = 0;
        this.startedAt = null;
        if (
            !liveReconnectRetries(issue, this.played) ||
            this.attempts >= LIVE_RECONNECT_WAITS_MS.length
        ) {
            if (this.attempts > 0) this.deps.notify(false, this.attempts);
            this.pendingState.set(false);
            return false;
        }
        const wait = LIVE_RECONNECT_WAITS_MS[this.attempts++];
        this.pendingState.set(true);
        this.deps.notify(true, this.attempts);
        this.clearTimer();
        this.timer = setTimeout(() => {
            this.timer = undefined;
            if (this.destroyed) return;
            this.pendingState.set(false);
            this.deps.reload();
        }, wait);
        return true;
    }

    destroy(): void {
        this.destroyed = true;
        this.clearTimer();
    }

    private sync(key: string): void {
        if (key === this.key) return;
        this.key = key;
        this.clearTimer();
        this.attempts = 0;
        this.played = false;
        this.startedAt = null;
        this.pendingState.set(false);
    }

    private clearTimer(): void {
        if (this.timer !== undefined) clearTimeout(this.timer);
        this.timer = undefined;
    }
}
