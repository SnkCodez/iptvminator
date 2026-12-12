package org.tvshell.iptvnator.ui;

public class DoubleBackTest {
    private static void check(boolean actual, boolean expected, String what) {
        if (actual != expected) throw new AssertionError("Double Back: " + what);
    }

    public static void main(String[] args) {
        DoubleBack back = new DoubleBack();
        check(back.press(1000), false, "the first Back only shows the notice");
        check(back.noticeShown(1000), true, "the notice is shown after the first Back");
        check(back.press(3999), true, "a second Back within 3 s leaves");
        check(back.noticeShown(3999), false, "leaving clears the notice");

        DoubleBack late = new DoubleBack();
        check(late.press(0), false, "first Back");
        check(late.noticeShown(2999), true, "the notice lasts 3 s");
        check(late.noticeShown(3000), false, "the notice is gone after 3 s");
        check(late.press(3000), false, "after 3 s the next Back is a first one again");
        check(late.press(3500), true, "and the one after it leaves");

        DoubleBack again = new DoubleBack();
        again.press(0);
        again.press(100);
        check(again.press(200), false, "after leaving, a Back is a first one again");

        check(DoubleBack.firstBackShowsControls(false), true, "a movie: the first Back shows the controls");
        check(DoubleBack.firstBackShowsControls(true), false, "a live channel: the first Back closes them");
        System.out.println("Double Back checks passed");
    }
}
