package org.tvshell.iptvnator.ui;

/**
 * A live channel that stops by itself in Media3 is opened again quietly (the loading ring, no
 * message): three attempts, 1 s, 2 s and 4 s apart; the error shows only if all of them fail.
 * The activity stops the old stream before each attempt, so the provider sees one connection
 * at a time. 30 s seen well start the count again; a new channel starts afresh (reset).
 *
 * Only after a cut (the channel had played): a channel that never started shows its error at
 * once, whatever it is. After a cut, network trouble (failed, timed out, a server error 5xx)
 * is retried; behind the live window at once (back to the live edge); 403 and 429 too, as many
 * single-connection providers answer so while they free the old connection. 401 and 404
 * never are, nor decoder and format errors.
 */
final class LiveReconnect {
    enum Kind { NETWORK, BEHIND_LIVE_WINDOW, HTTP, OTHER }

    static final long[] WAITS_MS = {1000, 2000, 4000};
    static final long STABLE_MS = 30_000;
    static final long GIVE_UP = -1;

    private int attempts;
    private boolean played;
    private boolean reconnecting;
    private long playingSince = -1;

    /** A channel opens: it has not played yet and no attempt was made. */
    void reset() {
        attempts = 0;
        played = false;
        reconnecting = false;
        playingSince = -1;
    }

    /** The picture moves at {@code now}. True once when it ends a reconnect. */
    boolean playing(long now) {
        played = true;
        if (playingSince < 0) playingSince = now;
        boolean recovered = reconnecting;
        reconnecting = false;
        return recovered;
    }

    /** Buffering, paused or stopped: the time seen well starts again. */
    void paused() {
        playingSince = -1;
    }

    /** The wait before the next attempt (ms), or {@link #GIVE_UP} to show the error. */
    long failed(Kind kind, int httpStatus, long now) {
        if (playingSince >= 0 && now - playingSince >= STABLE_MS) attempts = 0;
        playingSince = -1;
        if (!retries(kind, httpStatus, played) || attempts >= WAITS_MS.length) {
            reconnecting = false;
            return GIVE_UP;
        }
        long wait = kind == Kind.BEHIND_LIVE_WINDOW ? 0 : WAITS_MS[attempts];
        attempts++;
        reconnecting = true;
        return wait;
    }

    /** Attempts made since the channel opened or last played 30 s well. */
    int attempts() {
        return attempts;
    }

    /** An attempt is waiting or on its way. */
    boolean reconnecting() {
        return reconnecting;
    }

    static boolean retries(Kind kind, int httpStatus, boolean afterCut) {
        // A channel that never started is no cut: its error shows at once.
        if (!afterCut) return false;
        switch (kind) {
            case NETWORK:
            case BEHIND_LIVE_WINDOW:
                return true;
            case HTTP:
                if (httpStatus >= 500) return true;
                return httpStatus == 403 || httpStatus == 429;
            default:
                return false;
        }
    }
}
