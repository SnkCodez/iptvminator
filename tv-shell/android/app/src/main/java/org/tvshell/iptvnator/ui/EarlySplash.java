package org.tvshell.iptvnator.ui;

/**
 * When the native «Cargando» screen may go before the app is ready: only once the page's own
 * start screen is really drawn underneath. Two things must happen, in this order, in the same
 * page load: the WebView shows the new document, and then that page says its start screen can
 * be seen (assets/tvshell/splash-signal.js). A signal before the new document is shown may come
 * from the page being replaced, so it is dropped (that load keeps «Cargando», the safe side).
 * The shell then asks the WebView to
 * confirm a drawn frame. No confirmation within {@link #CONFIRM_TIMEOUT_MS}: «Cargando» stays
 * until the app is ready, as before (better a while longer than a grey gap). Pure Java, so it
 * is checked without Android.
 */
final class EarlySplash {
    /** How long the WebView has to confirm the frame with the page's start screen. */
    static final long CONFIRM_TIMEOUT_MS = 1000;

    private int load;
    private int asked;
    private boolean settled = true;
    private boolean visible;
    private boolean shown;
    private boolean hidden;

    /** A page load starts (with «Cargando» up). Returns its number. */
    int begin() {
        load++;
        asked = 0;
        settled = false;
        visible = false;
        shown = false;
        hidden = false;
        return load;
    }

    /**
     * The main frame starts a new document before the app is ready: a new load. True when
     * «Cargando» had already gone early and must come back over the new document.
     */
    boolean documentStarted() {
        boolean back = hidden;
        begin();
        return back;
    }

    /** The WebView shows the new document: the load to confirm, or -1 if nothing is to be asked yet. */
    int documentVisible() {
        visible = true;
        return ask();
    }

    /**
     * The page's start screen can be seen: the load to confirm, or -1 if nothing is to be asked.
     * Before the new document is shown the signal may be the old page's: dropped.
     */
    int startScreenShown() {
        if (!visible) return -1;
        shown = true;
        return ask();
    }

    private int ask() {
        if (settled || asked == load || !visible || !shown) return -1;
        asked = load;
        return load;
    }

    /** The WebView drew a frame for {@code forLoad}: true when «Cargando» goes now. */
    boolean confirmed(int forLoad) {
        if (settled || forLoad != load || asked != load) return false;
        settled = true;
        hidden = true;
        return true;
    }

    /** The confirmation for {@code forLoad} did not come in time: «Cargando» stays. */
    void timedOut(int forLoad) {
        if (forLoad == load) settled = true;
    }

    /** The app is ready, or the load failed: nothing is hidden early any more. */
    void finished() {
        settled = true;
        hidden = false;
    }
}
