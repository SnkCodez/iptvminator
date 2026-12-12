import { ApplicationRef, DestroyRef, inject } from '@angular/core';
import { TV_SHELL_CHANNEL_STEP_EVENT } from '@iptvnator/services/tv-shell-channel-bridge';

/** Called by the Android TV app (never throttled) while it waits for the page's next channel. */
export const TV_SHELL_FLUSH_GLOBAL = '__tvShellFlush';

type FlushWindow = Window & { [TV_SHELL_FLUSH_GLOBAL]?: () => void };

/**
 * While Media3 plays, Android hides this page and Chromium throttles its
 * timers (down to once a minute after a while). Angular's zoneless scheduler
 * runs on those timers, so the work after an Up/Down (the next stream for
 * Media3, the channel strip) waited tens of seconds and ran after the channel
 * was left, opening it again. Change detection runs at once instead: right
 * after each channel step (a microtask, which is never throttled) and whenever
 * the app calls the flush global (for pages that first wait for the network).
 */
export function flushTvShellPageOnChannelStep(view: Window | null): void {
    if (!view) return;
    const shell = view as FlushWindow;
    const appRef = inject(ApplicationRef);
    const flush = () => {
        try {
            appRef.tick();
        } catch {
            // Already inside a tick: that one applies the change.
        }
    };
    const step = () => queueMicrotask(flush);
    view.addEventListener(TV_SHELL_CHANNEL_STEP_EVENT, step);
    shell[TV_SHELL_FLUSH_GLOBAL] = flush;
    inject(DestroyRef).onDestroy(() => {
        view.removeEventListener(TV_SHELL_CHANNEL_STEP_EVENT, step);
        if (shell[TV_SHELL_FLUSH_GLOBAL] === flush)
            delete shell[TV_SHELL_FLUSH_GLOBAL];
    });
}
