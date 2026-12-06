package org.tvshell.iptvnator.ui;

public class ControlsAutoHideTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Controls auto-hide: " + what);
    }

    public static void main(String[] args) {
        ControlsAutoHide hide = new ControlsAutoHide();
        hide.keyPressed(0);
        check(!hide.tick(0, true, false), "just shown by a key");
        check(!hide.tick(3999, true, false), "still up just before 4 s");
        check(hide.tick(4000, true, false), "they hide 4 s after the last key, focus on a button or not");

        ControlsAutoHide again = new ControlsAutoHide();
        again.keyPressed(0);
        again.tick(0, true, false);
        again.keyPressed(3000);
        check(!again.tick(5000, true, false), "each key starts the 4 s again");
        check(again.tick(7000, true, false), "4 s after the last key");

        ControlsAutoHide paused = new ControlsAutoHide();
        paused.keyPressed(0);
        paused.tick(0, true, false);
        check(!paused.tick(10_000, true, true), "paused, a menu open, loading or choosing: they stay");
        check(!paused.tick(12_000, true, false), "after that ends they stay 4 more seconds");
        check(paused.tick(14_000, true, false), "and then hide");

        ControlsAutoHide media3 = new ControlsAutoHide();
        media3.keyPressed(0);
        media3.tick(0, true, false);
        media3.tick(4000, false, false);
        check(!media3.tick(20_000, true, false), "shown by Media3 itself long after the last key: not hidden at once");
        check(media3.tick(24_000, true, false), "but 4 s later");
        check(!media3.tick(30_000, false, false), "hidden controls are not hidden again");

        check(ControlsAutoHide.revealOnly(false, true, false), "hidden: the first arrow or OK only shows them");
        check(!ControlsAutoHide.revealOnly(true, true, false), "shown: the key does its job");
        check(!ControlsAutoHide.revealOnly(false, false, false), "Back and media keys are not navigation keys");
        check(!ControlsAutoHide.revealOnly(false, true, true), "the error screen keeps its buttons usable");
        System.out.println("Controls auto-hide checks passed");
    }
}
