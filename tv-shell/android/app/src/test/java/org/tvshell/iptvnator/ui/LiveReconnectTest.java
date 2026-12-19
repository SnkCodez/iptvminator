package org.tvshell.iptvnator.ui;

import org.tvshell.iptvnator.ui.LiveReconnect.Kind;

public class LiveReconnectTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Live reconnect: " + what);
    }

    public static void main(String[] args) {
        // A channel that played, then the provider stopped sending: three quiet attempts.
        LiveReconnect cut = new LiveReconnect();
        cut.playing(0);
        cut.paused();
        check(cut.failed(Kind.NETWORK, -1, 10_000) == 1000, "first attempt after 1 s");
        check(cut.failed(Kind.NETWORK, -1, 12_000) == 2000, "second after 2 s");
        check(cut.failed(Kind.NETWORK, -1, 16_000) == 4000, "third after 4 s");
        check(cut.failed(Kind.NETWORK, -1, 22_000) == LiveReconnect.GIVE_UP, "then the error shows");
        check(cut.attempts() == 3, "three attempts were made");

        // After a cut, a single-connection provider may answer 403, 429 or 509 while it frees the old one.
        for (int status : new int[] {403, 429, 509, 500, 503}) {
            LiveReconnect busy = new LiveReconnect();
            busy.playing(0);
            check(busy.failed(Kind.HTTP, status, 5_000) == 1000, "after a cut, HTTP " + status + " is retried");
        }
        for (int status : new int[] {401, 404, 400, 410}) {
            LiveReconnect gone = new LiveReconnect();
            gone.playing(0);
            check(gone.failed(Kind.HTTP, status, 5_000) == LiveReconnect.GIVE_UP, "after a cut, HTTP " + status + " is not");
        }

        // A channel that never started is no cut: any error shows at once, never a reconnect.
        for (int status : new int[] {401, 403, 404, 429, 500, 503, 509}) {
            check(new LiveReconnect().failed(Kind.HTTP, status, 0) == LiveReconnect.GIVE_UP,
                "first open, HTTP " + status + ": the error at once");
        }
        check(new LiveReconnect().failed(Kind.NETWORK, -1, 0) == LiveReconnect.GIVE_UP,
            "first open, a network error: the error at once");
        check(new LiveReconnect().failed(Kind.BEHIND_LIVE_WINDOW, -1, 0) == LiveReconnect.GIVE_UP,
            "first open, behind the live window: the error at once");
        check(!new LiveReconnect().reconnecting(), "nothing reconnects before the first picture");

        // Not network trouble: a decoder or format error is never retried.
        LiveReconnect decoder = new LiveReconnect();
        decoder.playing(0);
        check(decoder.failed(Kind.OTHER, -1, 5_000) == LiveReconnect.GIVE_UP, "a decoder error shows at once");

        // Behind the live window: back to the live edge at once (it still counts).
        LiveReconnect behind = new LiveReconnect();
        behind.playing(0);
        check(behind.failed(Kind.BEHIND_LIVE_WINDOW, -1, 5_000) == 0, "behind the live window: at once");
        check(behind.attempts() == 1, "and it counts as an attempt");

        // 30 s seen well after a reconnect: the next cut starts again from the first attempt.
        LiveReconnect stable = new LiveReconnect();
        stable.playing(0);
        stable.failed(Kind.NETWORK, -1, 1_000);
        stable.failed(Kind.NETWORK, -1, 2_500);
        stable.playing(5_000);
        check(stable.failed(Kind.NETWORK, -1, 34_999) == 4000, "under 30 s seen: the count goes on");
        stable.playing(40_000);
        check(stable.failed(Kind.NETWORK, -1, 70_000) == 1000, "30 s seen: the count starts again");

        // A stall in between does not count as seen well.
        LiveReconnect stalls = new LiveReconnect();
        stalls.playing(0);
        stalls.failed(Kind.NETWORK, -1, 1_000);
        stalls.playing(2_000);
        stalls.paused();
        stalls.playing(31_000);
        check(stalls.failed(Kind.NETWORK, -1, 33_000) == 2000, "seen well since the stall only: the count goes on");

        // A new channel starts afresh.
        LiveReconnect zap = new LiveReconnect();
        zap.playing(0);
        zap.failed(Kind.NETWORK, -1, 1_000);
        zap.failed(Kind.NETWORK, -1, 2_000);
        zap.reset();
        check(zap.attempts() == 0, "a new channel: no attempts yet");
        check(zap.failed(Kind.HTTP, 403, 3_000) == LiveReconnect.GIVE_UP, "and it has not played yet: 403 shows the error");
        check(!zap.reconnecting(), "nothing to reconnect after the error");

        LiveReconnect flag = new LiveReconnect();
        flag.playing(0);
        check(!flag.reconnecting(), "playing: not reconnecting");
        flag.failed(Kind.NETWORK, -1, 1_000);
        check(flag.reconnecting(), "an attempt is on its way");
        check(flag.playing(3_000), "playing again after an attempt reports the recovery once");
        check(!flag.reconnecting() && !flag.playing(3_500), "only once");
    }
}
