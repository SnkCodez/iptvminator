type TvShellWindow = Window & {
    TvShell?: { postMessage?: unknown };
    __tvShellTouchLayout?: boolean;
};

/**
 * The Android TV app showing its TV layout: the `TvShell` bridge is present
 * and the app did not switch to its phone/tablet (touch) layout. Not a PC,
 * not a browser, not the other Android app.
 */
export function isTvShellLayout(view: Window | null | undefined): boolean {
    const shell = view as TvShellWindow | null | undefined;
    return (
        typeof shell?.TvShell?.postMessage === 'function' &&
        shell.__tvShellTouchLayout !== true
    );
}
