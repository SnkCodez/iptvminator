package org.tvshell.iptvnator.ui;

/**
 * Back twice to leave the fullscreen player on the TV: the first Back only shows the controls and
 * "Press Back again to exit"; a second one within {@link #WINDOW_MS} leaves. After the window the
 * notice goes and the next Back is a first one again. Pure Java, so it is checked without Android.
 */
final class DoubleBack {
    static final long WINDOW_MS = 3000;

    private boolean armed;
    private long armedUntil;

    /** A Back at {@code now} (ms): true when it leaves, false when it only shows the notice. */
    boolean press(long now) {
        if (armed && now < armedUntil) {
            armed = false;
            return true;
        }
        armed = true;
        armedUntil = now + WINDOW_MS;
        return false;
    }

    /**
     * The first Back on a movie or an episode shows the controls (to pause or seek before
     * leaving); on a live channel it closes them, so Up/Down change the channel at once.
     */
    static boolean firstBackShowsControls(boolean live) {
        return !live;
    }

    /** Is the "press Back again" notice still on at {@code now}? */
    boolean noticeShown(long now) {
        return armed && now < armedUntil;
    }
}
