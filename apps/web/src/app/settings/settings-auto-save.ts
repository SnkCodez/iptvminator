import {
    computed,
    DestroyRef,
    inject,
    Injectable,
    InjectionToken,
    signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SettingsFormFacade } from './settings-form.facade';

/** Settings save themselves. Specs of the save engine turn it off. */
export const SETTINGS_AUTO_SAVE = new InjectionToken<boolean>(
    'SETTINGS_AUTO_SAVE',
    { providedIn: 'root', factory: () => true }
);

/**
 * Controls the user types into. They are written once the field is left (or
 * Enter is pressed) and valid, not on every key: the remote-control server
 * would restart per digit, and a half-typed EPG address would be fetched.
 */
const TYPED_SETTINGS = [
    'epgUrl',
    'epgOffsetMinutes',
    'mpvPlayerPath',
    'mpvPlayerArguments',
    'vlcPlayerPath',
    'vlcPlayerArguments',
    'embeddedMpvExtraOptions',
    'recordingFolder',
    'remoteControlPort',
    'tmdb.apiKey',
];

export function isTypedSettingsPath(path: string): boolean {
    return TYPED_SETTINGS.some(
        (typed) => path === typed || path.startsWith(`${typed}.`)
    );
}

/** Writes the changed paths `accept` lets through; resolves when settled. */
export type SettingsAutoSaveWrite = (
    accept: (path: string) => boolean
) => Promise<unknown>;

/**
 * Saves settings as they are chosen: a switch, select or theme at once, a
 * typed value when its field is left. Every write carries only those paths,
 * so a setting another surface changed meanwhile keeps its newer value.
 */
@Injectable()
export class SettingsAutoSave {
    private readonly enabled = inject(SETTINGS_AUTO_SAVE);
    private readonly form = inject(SettingsFormFacade);
    private readonly destroyRef = inject(DestroyRef);
    private write?: SettingsAutoSaveWrite;
    private scheduled = false;
    private typedPending = false;
    private deferred = false;
    private deferredTyped = false;
    private readonly writing = signal(0);

    /**
     * Nothing is waiting to be written and no write is under way. Unsettled
     * writes change only when a write starts or ends, which `writing` tracks.
     */
    readonly allSaved = computed(
        () =>
            this.form.changedPaths().length === 0 &&
            this.writing() === 0 &&
            !this.form.hasUnsettledWrites()
    );

    /** Starts saving changes; call once the form shows the saved settings. */
    start(write: SettingsAutoSaveWrite): void {
        // Settings may have closed while they were still loading.
        if (!this.enabled || this.write || this.destroyRef.destroyed) return;
        this.write = write;
        this.form.form.valueChanges
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.schedule(false));
        // Leaving settings (Esc, Back) may not move the focus out of a field
        // first: its valid typed value is written on the way out. Closing
        // the window or reloading asks nothing; the write is started anyway.
        const flushOnUnload = () => this.flush(true);
        window.addEventListener('pagehide', flushOnUnload);
        this.destroyRef.onDestroy(() => {
            window.removeEventListener('pagehide', flushOnUnload);
            this.flush(true);
        });
    }

    /** A typed field was left or confirmed: its valid value is written. */
    commitTyped(): void {
        this.schedule(true);
    }

    /** Enter confirms a one-line field; in a text area it is a new line. */
    commitTypedOnEnter(event: Event): void {
        if ((event.target as Element | null)?.tagName !== 'TEXTAREA') {
            this.commitTyped();
        }
    }

    /** One write per burst of changes (a patch emits once per control). */
    private schedule(typed: boolean): void {
        if (!this.write) return;
        this.typedPending ||= typed;
        if (this.scheduled) return;
        this.scheduled = true;
        queueMicrotask(() => {
            this.scheduled = false;
            const includeTyped = this.typedPending;
            this.typedPending = false;
            this.flush(includeTyped);
        });
    }

    /**
     * One write at a time: what changes meanwhile waits for it to settle,
     * then goes in one write (the rebase keeps edits made meanwhile). A
     * write that never settles (a stuck store) would hold the rest back;
     * accepted, since the store and the backend bridge always answer.
     */
    private flush(includeTyped: boolean): void {
        if (this.writing() > 0) {
            this.deferredTyped ||= includeTyped;
            this.deferred = true;
            return;
        }
        const changed = this.form.changedPaths();
        const paths = new Set(
            changed.filter(
                (path) =>
                    (includeTyped || !isTypedSettingsPath(path)) &&
                    this.isValid(path)
            )
        );
        // A failed write stays unsettled and is written again with the next
        // one, even when the edit went back to the saved value (the store
        // may still hold the failed one); not on every key of a typed field.
        const retry =
            this.form.hasUnsettledWrites() &&
            (includeTyped || changed.length === 0);
        if ((paths.size || retry) && this.write) {
            this.writing.set(1);
            void this.write((path) => paths.has(path)).finally(() => {
                this.writing.set(0);
                if (!this.deferred) return;
                const typed = this.deferredTyped;
                this.deferred = this.deferredTyped = false;
                this.flush(typed);
            });
        }
    }

    private isValid(path: string): boolean {
        // An unfinished EPG row makes the list invalid, but it is left out
        // of the write (`savableEpgUrls`): the other sources still save.
        if (path === 'epgUrl') return true;
        const control = this.form.form.get(path);
        return !control || control.valid || control.disabled;
    }
}
