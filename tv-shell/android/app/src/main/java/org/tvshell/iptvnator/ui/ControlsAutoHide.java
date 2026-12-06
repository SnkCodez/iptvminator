package org.tvshell.iptvnator.ui;

/**
 * Media3's controls with a remote (TV layout), as the web player's: they hide {@link #DELAY_MS}
 * after the last key even with the focus on a button; with a menu open, paused, loading or a
 * timeline point being chosen ("busy") they stay, and the 4 s start again once that ends. While
 * they are hidden, the first navigation key only shows them: it does not press the focused
 * button. Media3's own timeout is off, so this is the only rule. Pure Java, so it is checked
 * without Android; the activity calls {@link #tick} about twice a second while they are up.
 */
final class ControlsAutoHide {
    static final long DELAY_MS = 4000;

    private long hideAt;
    private boolean wasVisible;

    /** A key at {@code now}: the 4 s start again. */
    void keyPressed(long now) {
        hideAt = now + DELAY_MS;
    }

    /**
     * Called while the activity runs: true when the controls should hide now. {@code visible}:
     * the controls are on screen; {@code busy}: a menu is open, paused, loading or choosing.
     */
    boolean tick(long now, boolean visible, boolean busy) {
        boolean appeared = visible && !wasVisible;
        wasVisible = visible;
        if (!visible) return false;
        // Shown by Media3 itself (a pause, the stream starting): 4 s from now.
        if (appeared && hideAt < now) hideAt = now + DELAY_MS;
        if (busy) {
            hideAt = Math.max(hideAt, now + DELAY_MS);
            return false;
        }
        return now >= hideAt;
    }

    /** While the controls are hidden, does this key only show them (and press nothing)? */
    static boolean revealOnly(boolean controlsVisible, boolean navigationKey, boolean errorShown) {
        return !controlsVisible && navigationKey && !errorShown;
    }
}
