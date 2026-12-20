package org.tvshell.iptvnator.ui;

/**
 * Up/Down in Media3 on a live channel (TV layout) ask the web app for the next (Up) or previous
 * (Down) channel of the category. One change at a time: presses while one is on its way are kept
 * (Up +1, Down -1, so an Up and a Down cancel out) and sent one by one as each new channel
 * arrives. A channel that arrives while presses still wait is only held, not opened: the
 * provider sees a connection only for the channel the presses end on (many allow just one). If
 * the web app does not answer within {@link #TIMEOUT_MS}, the waiting presses are dropped and the
 * held channel opens ({@link #expire}); when the channel is left ({@link #reset}) everything is
 * dropped, so a late answer never opens a channel again. The channel the presses end on opens
 * {@link #GAP_MS} after the last press ({@link #open}); a press in between drops it, as on the
 * web player (tv.js). Pure Java, so it is checked without Android; {@code S} is whatever
 * describes a stream.
 */
final class ChannelZapper<S> {
    static final long TIMEOUT_MS = 8000;
    /** Above the slowest rhythm measured on the TV Box S remote (270 ms between presses). */
    static final long GAP_MS = 300;

    private boolean pending;
    private long pendingSince;
    private long lastPress;
    private int waiting;
    private S held;

    /**
     * Up ({@code step} 1) or Down (-1) at {@code now}: the step to send to the web app now (1 or
     * -1), or 0 when it waits for the change on its way.
     */
    int press(int step, long now) {
        lastPress = now;
        if (isPending(now)) {
            waiting += step;
            return 0;
        }
        // A channel waiting out the gap never opens: the next one is asked for at once.
        held = null;
        waiting = 0;
        return send(step, now);
    }

    /**
     * The web app's next channel arrived at {@code now}. Returns the next step to send (1 or -1)
     * while presses wait, and then {@code stream} is held, not to be opened; 0 when it is the
     * channel to open, {@link #openIn} ms later.
     */
    int received(S stream, long now) {
        pending = false;
        held = stream;
        if (waiting == 0) return 0;
        int step = waiting > 0 ? 1 : -1;
        waiting -= step;
        return send(step, now);
    }

    /** In how many ms the channel to open may open (0: now), or -1 when there is none. */
    long openIn(long now) {
        if (pending || waiting != 0 || held == null) return -1;
        return Math.max(0, lastPress + GAP_MS - now);
    }

    /** The channel the presses ended on, once {@link #GAP_MS} passed since the last one; or null. */
    S open(long now) {
        long wait = openIn(now);
        return wait == 0 ? takeHeld() : null;
    }

    /**
     * No answer within the timeout: the waiting presses are dropped. Returns the held channel to
     * open (the last one that arrived), or null.
     */
    S expire(long now) {
        if (!pending || now - pendingSince < TIMEOUT_MS) return null;
        return takeHeld();
    }

    /** The web app could not be asked: the waiting presses are dropped; the held channel to open. */
    S giveUp() {
        return takeHeld();
    }

    /** The channel was left: nothing is on its way, nothing waits and nothing is held. */
    void reset() {
        takeHeld();
    }

    boolean isPending(long now) {
        return pending && now - pendingSince < TIMEOUT_MS;
    }

    private S takeHeld() {
        S stream = held;
        held = null;
        pending = false;
        waiting = 0;
        return stream;
    }

    private int send(int step, long now) {
        pending = true;
        pendingSince = now;
        return step;
    }
}
