package org.tvshell.iptvnator.ui;

public class TimelineScrubTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Timeline: " + what);
    }

    private static void is(TimelineScrub.Result result, TimelineScrub.Kind kind, long value, String what) {
        check(result.kind == kind && result.value == value,
            what + " (got " + result.kind + " " + result.value + ")");
    }

    public static void main(String[] args) {
        TimelineScrub scrub = new TimelineScrub();
        long position = 120_000;
        long duration = 600_000;

        is(scrub.arrow(+1, 0, position, duration), TimelineScrub.Kind.EXPLAIN, +1, "one Right only explains");
        check(!scrub.isChoosing(), "one Right does not start choosing");
        is(scrub.arrow(+1, 800, position, duration), TimelineScrub.Kind.EXPLAIN, +1,
            "a second Right after half a second only explains again");
        is(scrub.arrow(+1, 1200, position, duration), TimelineScrub.Kind.CHOOSING, 130_000,
            "a double Right chooses 10 s later");
        is(scrub.arrow(+1, 1300, position, duration), TimelineScrub.Kind.CHOOSING, 140_000,
            "each further Right moves the point");
        is(scrub.arrow(-1, 1400, position, duration), TimelineScrub.Kind.CHOOSING, 130_000,
            "Left moves it back");
        is(scrub.ok(), TimelineScrub.Kind.JUMP, 130_000, "OK jumps to the chosen point");
        check(!scrub.isChoosing(), "after the jump no point is chosen");
        is(scrub.ok(), TimelineScrub.Kind.NONE, 0, "OK without a chosen point is not ours");

        is(scrub.arrow(-1, 5000, position, duration), TimelineScrub.Kind.EXPLAIN, -1, "one Left only explains");
        is(scrub.arrow(+1, 5100, position, duration), TimelineScrub.Kind.EXPLAIN, +1,
            "Left then Right is not a double tap");
        is(scrub.arrow(-1, 9000, position, duration), TimelineScrub.Kind.EXPLAIN, -1, "Left");
        is(scrub.arrow(-1, 9200, position, duration), TimelineScrub.Kind.CHOOSING, 110_000,
            "a double Left chooses 10 s earlier");
        is(scrub.back(), TimelineScrub.Kind.CANCEL, 0, "Back cancels");
        is(scrub.back(), TimelineScrub.Kind.NONE, 0, "Back without a chosen point is not ours");

        TimelineScrub edges = new TimelineScrub();
        edges.arrow(-1, 0, 4_000, duration);
        is(edges.arrow(-1, 100, 4_000, duration), TimelineScrub.Kind.CHOOSING, 0, "never before the start");
        edges.back();
        edges.arrow(+1, 1000, 595_000, duration);
        is(edges.arrow(+1, 1100, 595_000, duration), TimelineScrub.Kind.CHOOSING, 600_000, "never past the end");
        edges.reset();
        check(!edges.isChoosing(), "reset forgets the point");
        check(TimelineScrub.clock(130_000).equals("2:10"), "clock m:ss");
        check(TimelineScrub.clock(5_000).equals("0:05"), "clock under a minute");
        check(TimelineScrub.clock(3_725_000).equals("1:02:05"), "clock h:mm:ss");
        System.out.println("Timeline scrub checks passed");
    }
}
