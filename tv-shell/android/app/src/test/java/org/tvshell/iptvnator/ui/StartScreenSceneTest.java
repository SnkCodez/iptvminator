package org.tvshell.iptvnator.ui;

public class StartScreenSceneTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Start screen scene: " + what);
    }

    public static void main(String[] args) {
        check(StartScreenScene.DAY.equals(StartScreenScene.fromPage("day")), "the page says Day");
        check(StartScreenScene.NIGHT.equals(StartScreenScene.fromPage("night")), "the page says Night");
        check(StartScreenScene.fromPage("Day") == null, "only the page's exact words count");
        check(StartScreenScene.fromPage("") == null, "an empty report is ignored");
        check(StartScreenScene.fromPage(null) == null, "a missing report is ignored");
        check(StartScreenScene.fromPage(1.0) == null, "a number is ignored");
        check(StartScreenScene.fromPage("dawn") == null, "an unknown scene is ignored");

        check(StartScreenScene.isDay("day"), "a saved Day shows Day");
        check(!StartScreenScene.isDay("night"), "a saved Night shows Night");
        check(!StartScreenScene.isDay(null), "nothing saved yet (first start): Night, as in the page");
        check(!StartScreenScene.isDay("dawn"), "an unknown saved value: Night");
        System.out.println("Start screen scene checks passed");
    }
}
