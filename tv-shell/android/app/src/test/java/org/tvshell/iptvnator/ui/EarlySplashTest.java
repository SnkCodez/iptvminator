package org.tvshell.iptvnator.ui;

public class EarlySplashTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Early splash: " + what);
    }

    public static void main(String[] args) {
        check(EarlySplash.CONFIRM_TIMEOUT_MS == 1000, "the WebView has 1 s to confirm the frame");

        EarlySplash shown = new EarlySplash();
        int load = shown.begin();
        check(shown.documentVisible() < 0, "the new page is visible, but its start screen is not up yet");
        int asked = shown.startScreenShown();
        check(asked == load, "both: ask the WebView to confirm the start screen is drawn");
        check(shown.startScreenShown() < 0, "a second signal does not ask again");
        check(shown.confirmed(asked), "confirmed in time: «Cargando» goes early");
        check(!shown.confirmed(asked), "and only once");

        EarlySplash order = new EarlySplash();
        int o = order.begin();
        check(order.startScreenShown() < 0, "a signal before the new page is visible asks nothing");
        check(order.documentVisible() < 0, "and is dropped: it may be the old page's");
        check(order.startScreenShown() == o, "the page's own signal, after it is visible, asks");

        EarlySplash late = new EarlySplash();
        int slow = late.begin();
        late.documentVisible();
        late.startScreenShown();
        late.timedOut(slow);
        check(!late.confirmed(slow), "no confirmation within 1 s: «Cargando» stays until the app is ready");
        check(late.startScreenShown() < 0, "nor is it asked again for that load");

        EarlySplash repeats = new EarlySplash();
        int rep = repeats.begin();
        check(repeats.documentVisible() < 0, "page visible, no signal yet: nothing asked");
        check(repeats.startScreenShown() == rep, "the page's signal: asked once");
        repeats.timedOut(rep);
        check(repeats.startScreenShown() < 0,
            "the page repeats its signal after the confirmation ran out: not asked again");
        check(repeats.startScreenShown() < 0, "nor on the next repeat");
        check(repeats.documentVisible() < 0, "nor when the page is reported visible again");
        check(!repeats.confirmed(rep), "and «Cargando» stays until the app is ready");

        EarlySplash stale = new EarlySplash();
        stale.begin();
        stale.documentVisible();
        int reload = stale.begin();
        check(stale.startScreenShown() < 0,
            "after a reload, a signal from the old page (new one not visible yet) asks nothing");
        check(stale.documentVisible() < 0,
            "the new page, once visible, does not take the old page's signal for its own");
        check(!stale.confirmed(reload), "so «Cargando» does not go over a page without its start screen");
        check(stale.startScreenShown() == reload, "the new page's own signal asks");

        EarlySplash reloads = new EarlySplash();
        int first = reloads.begin();
        reloads.documentVisible();
        reloads.startScreenShown();
        int second = reloads.begin();
        check(!reloads.confirmed(first), "a confirmation for an earlier load does not hide the new «Cargando»");
        reloads.documentVisible();
        int again = reloads.startScreenShown();
        check(again == second, "the new load asks for its own confirmation");
        reloads.timedOut(first);
        check(reloads.confirmed(again), "an earlier load's timeout does not cancel the new one");

        EarlySplash navigates = new EarlySplash();
        int n1 = navigates.begin();
        navigates.documentVisible();
        navigates.confirmed(navigates.startScreenShown());
        check(navigates.documentStarted(), "the page navigates before it is ready: «Cargando» comes back");
        check(!navigates.documentStarted(), "and only when it had gone early");
        EarlySplash still = new EarlySplash();
        still.begin();
        check(!still.documentStarted(), "«Cargando» still up: nothing to bring back");

        EarlySplash ready = new EarlySplash();
        int r = ready.begin();
        ready.finished();
        ready.documentVisible();
        check(ready.startScreenShown() < 0, "the app is already ready (or failed): nothing to hide early");
        EarlySplash readyMidway = new EarlySplash();
        int m = readyMidway.begin();
        readyMidway.documentVisible();
        readyMidway.startScreenShown();
        readyMidway.finished();
        check(!readyMidway.confirmed(m), "the app got ready first: the late confirmation does nothing");
        EarlySplash readyAfterEarly = new EarlySplash();
        readyAfterEarly.begin();
        readyAfterEarly.documentVisible();
        readyAfterEarly.confirmed(readyAfterEarly.startScreenShown());
        readyAfterEarly.finished();
        check(!readyAfterEarly.documentStarted(), "after the app is ready, a navigation does not bring «Cargando» back");

        EarlySplash none = new EarlySplash();
        int z = none.begin();
        none.documentVisible();
        check(!none.confirmed(z), "no signal from the page: never hidden early (as before)");
        check(r == 1 && z == 1 && n1 == 1 && m == 1, "each fresh tracker numbers its first load 1");
        System.out.println("Early splash checks passed");
    }
}
