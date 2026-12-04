package org.tvshell.iptvnator.ui;

/**
 * Left/Right on Media3's timeline, as on the web player's (tv.js): one tap only explains; a
 * double tap (within {@link #DOUBLE_TAP_MS}) starts choosing a point {@link #STEP_MS} away,
 * each further tap moves it, OK jumps there and Back cancels. Pure Java, so it is checked
 * without Android; the activity shows the notes and seeks.
 */
final class TimelineScrub {
    static final long DOUBLE_TAP_MS = 500;
    static final long STEP_MS = 10_000;

    /** What a key did: nothing for us, only explain, or a point chosen (to show or to jump to). */
    enum Kind { NONE, EXPLAIN, CHOOSING, JUMP, CANCEL }

    static final class Result {
        final Kind kind;
        /** Left (-1) or right (+1) for EXPLAIN; the chosen point (ms) for CHOOSING and JUMP. */
        final long value;

        Result(Kind kind, long value) {
            this.kind = kind;
            this.value = value;
        }
    }

    private static final Result NONE = new Result(Kind.NONE, 0);

    private int tapDirection;
    private long tapAt = Long.MIN_VALUE;
    private boolean choosing;
    private long target;

    boolean isChoosing() {
        return choosing;
    }

    /** Left (-1) or Right (+1) at {@code now}, with the video at {@code position} of {@code duration} (ms). */
    Result arrow(int direction, long now, long position, long duration) {
        if (choosing) {
            target = clamp(target + direction * STEP_MS, duration);
            return new Result(Kind.CHOOSING, target);
        }
        boolean second = direction == tapDirection && now - tapAt <= DOUBLE_TAP_MS;
        tapDirection = direction;
        tapAt = now;
        if (!second) return new Result(Kind.EXPLAIN, direction);
        tapAt = Long.MIN_VALUE;
        choosing = true;
        target = clamp(position + direction * STEP_MS, duration);
        return new Result(Kind.CHOOSING, target);
    }

    /** OK: jump to the chosen point (nothing when no point is being chosen). */
    Result ok() {
        if (!choosing) return NONE;
        choosing = false;
        return new Result(Kind.JUMP, target);
    }

    /** Back: cancel the chosen point without moving (nothing when no point is being chosen). */
    Result back() {
        if (!choosing) return NONE;
        choosing = false;
        return new Result(Kind.CANCEL, 0);
    }

    /** The timeline lost the focus or the video changed: forget the taps and the point. */
    void reset() {
        choosing = false;
        tapAt = Long.MIN_VALUE;
    }

    /** A point as the web's note shows it: m:ss, or h:mm:ss from one hour. */
    static String clock(long ms) {
        long s = Math.max(0, Math.round(ms / 1000.0));
        long h = s / 3600, m = (s % 3600) / 60, r = s % 60;
        String mm = h > 0 && m < 10 ? "0" + m : String.valueOf(m);
        return (h > 0 ? h + ":" : "") + mm + ":" + (r < 10 ? "0" : "") + r;
    }

    private static long clamp(long point, long duration) {
        long max = duration > 0 ? duration : Long.MAX_VALUE;
        return Math.max(0, Math.min(max, point));
    }
}
