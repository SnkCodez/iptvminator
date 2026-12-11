package org.tvshell.iptvnator.ui;

/**
 * Up/Down in Media3 on a live channel (TV layout) ask the web app for the next (Up) or previous
 * (Down) channel of the category. One change at a time: while one is on its way, further Up/Down are
 * ignored, so the provider never sees two streams opening (many allow only one connection). If
 * the web app does not answer within {@link #TIMEOUT_MS}, Up/Down work again. Pure Java, so it
 * is checked without Android.
 */
final class ChannelZapper {
    static final long TIMEOUT_MS = 8000;

    private boolean pending;
    private long pendingSince;

    /** Up/Down at {@code now}: true when the request may go to the web app. */
    boolean request(long now) {
        if (pending && now - pendingSince < TIMEOUT_MS) return false;
        pending = true;
        pendingSince = now;
        return true;
    }

    /** The new channel arrived (or the web app had none to give): Up/Down work again. */
    void settled() {
        pending = false;
    }

    boolean isPending(long now) {
        return pending && now - pendingSince < TIMEOUT_MS;
    }
}
