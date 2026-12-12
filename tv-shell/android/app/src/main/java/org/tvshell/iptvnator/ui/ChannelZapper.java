package org.tvshell.iptvnator.ui;

/**
 * Up/Down in Media3 on a live channel (TV layout) ask the web app for the next (Up) or previous
 * (Down) channel of the category. One change at a time, so the provider never sees two streams
 * opening (many allow only one connection): presses while one is on its way are kept (Up +1,
 * Down -1, so an Up and a Down cancel out) and sent one by one as each new channel arrives. If
 * the web app does not answer within {@link #TIMEOUT_MS}, the kept presses are dropped, and so
 * they are when the channel is left ({@link #reset}): a late answer must never open a channel
 * again. Pure Java, so it is checked without Android.
 */
final class ChannelZapper {
    static final long TIMEOUT_MS = 8000;

    private boolean pending;
    private long pendingSince;
    private int waiting;

    /**
     * Up ({@code step} 1) or Down (-1) at {@code now}: the step to send to the web app now (1 or
     * -1), or 0 when it waits for the change on its way.
     */
    int press(int step, long now) {
        if (isPending(now)) {
            waiting += step;
            return 0;
        }
        waiting = 0;
        return send(step, now);
    }

    /** The new channel arrived (or the web app had none to give): the next step to send, or 0. */
    int settled(long now) {
        pending = false;
        if (waiting == 0) return 0;
        int step = waiting > 0 ? 1 : -1;
        waiting -= step;
        return send(step, now);
    }

    /** The channel was left: nothing is on its way and nothing waits. */
    void reset() {
        pending = false;
        waiting = 0;
    }

    boolean isPending(long now) {
        return pending && now - pendingSince < TIMEOUT_MS;
    }

    private int send(int step, long now) {
        pending = true;
        pendingSince = now;
        return step;
    }
}
