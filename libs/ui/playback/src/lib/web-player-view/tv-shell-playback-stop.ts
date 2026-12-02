import { DestroyRef, ElementRef, effect, inject, signal } from '@angular/core';

/** Dispatched by the Android TV shell's remote layer (tv-shell tv.js) from inside a player. */
export const TV_SHELL_STOP_PLAYBACK_EVENT = 'tvshell-stop-playback';
/** Dispatched by the same layer on window when OK starts something again. */
export const TV_SHELL_RESUME_PLAYBACK_EVENT = 'tvshell-resume-playback';

/**
 * Back on a live channel in the Android TV shell stops it for real: tv.js
 * dispatches TV_SHELL_STOP_PLAYBACK_EVENT from inside this player, which
 * suspends the playback engine. Angular then destroys it, and the engine
 * closes its provider connection: many providers allow only one, so a paused
 * engine would keep blocking the next channel. The next OK (the resume event)
 * or another stream lifts the stop. Nothing else sends these events, so other
 * runtimes are unaffected.
 */
export class TvShellPlaybackStop {
    readonly stopped = signal(false);

    constructor(sessionKey: () => string) {
        const host = inject(ElementRef<HTMLElement>)
            .nativeElement as HTMLElement;
        const stop = () => this.stopped.set(true);
        const resume = () => this.stopped.set(false);
        host.addEventListener(TV_SHELL_STOP_PLAYBACK_EVENT, stop);
        globalThis.addEventListener?.(TV_SHELL_RESUME_PLAYBACK_EVENT, resume);
        inject(DestroyRef).onDestroy(() => {
            host.removeEventListener(TV_SHELL_STOP_PLAYBACK_EVENT, stop);
            globalThis.removeEventListener?.(
                TV_SHELL_RESUME_PLAYBACK_EVENT,
                resume
            );
        });
        // Another stream in this player is a new start, not the stopped one.
        let previous: string | undefined;
        effect(() => {
            const key = sessionKey();
            if (previous !== undefined && key !== previous)
                this.stopped.set(false);
            previous = key;
        });
    }
}
