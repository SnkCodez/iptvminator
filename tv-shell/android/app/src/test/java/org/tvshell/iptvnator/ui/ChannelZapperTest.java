package org.tvshell.iptvnator.ui;

public class ChannelZapperTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Channel zapper: " + what);
    }

    public static void main(String[] args) {
        ChannelZapper<String> zapper = new ChannelZapper<>();
        check(zapper.press(1, 0) == 1, "the first Up goes to the web app at once");
        check(zapper.isPending(10), "a change is on its way");
        check(zapper.press(1, 150) == 0, "a second Up while it is on its way waits");
        check(zapper.press(1, 300) == 0, "and so does a third");
        check(zapper.received("ch2", 400) == 1, "channel 2 arrives while two Ups wait: the next Up goes");
        check(zapper.received("ch3", 500) == 1, "channel 3 arrives: the last Up goes");
        check(zapper.received("ch4", 600) == 0, "channel 4 arrives with nothing waiting: it is the one to open");
        check("ch4".equals(zapper.open(600)), "channel 4 opens (the gap after the last press)");
        check(zapper.giveUp() == null, "channels 2 and 3 were only held, never left to open");
        check(!zapper.isPending(600), "no change on its way");

        // The channel a press ends on opens GAP_MS after that press, never sooner: a press in
        // between drops it, so the provider never sees a connection that is cut at once.
        ChannelZapper<String> gap = new ChannelZapper<>();
        gap.press(1, 0);
        check(gap.received("a", 100) == 0, "channel a arrives 100 ms after the press");
        check(gap.openIn(100) == ChannelZapper.GAP_MS - 100, "it waits until the gap after the press");
        check(gap.open(ChannelZapper.GAP_MS - 1) == null, "not a moment sooner");
        check("a".equals(gap.open(ChannelZapper.GAP_MS)), "then it opens");
        check(gap.open(ChannelZapper.GAP_MS + 10) == null, "only once");

        ChannelZapper<String> again = new ChannelZapper<>();
        again.press(1, 0);
        again.received("a", 100);
        check(again.press(1, 200) == 1, "a press while channel a waits: the next step goes at once");
        check(again.open(300) == null, "and channel a never opens");
        check(again.received("b", 300) == 0 && again.openIn(300) == ChannelZapper.GAP_MS - 100,
            "channel b waits the gap from that press");
        check("b".equals(again.open(200 + ChannelZapper.GAP_MS)), "channel b opens");

        // Presses 270 ms apart (the slowest rhythm measured on the TV Box S remote) are still
        // one burst: the channels in between never open.
        ChannelZapper<String> rhythm = new ChannelZapper<>();
        rhythm.press(1, 0);
        rhythm.received("a", 40);
        check(rhythm.open(269) == null, "channel a still waits 269 ms after the press");
        check(rhythm.press(1, 270) == 1, "the next press 270 ms later goes at once");
        check(rhythm.open(300) == null, "and channel a never opens");

        ChannelZapper<String> slow = new ChannelZapper<>();
        slow.press(-1, 0);
        check(slow.received("a", 1000) == 0 && slow.openIn(1000) == 0, "a slow answer opens at once");
        check("a".equals(slow.open(1000)), "the slow channel opens");

        ChannelZapper<String> mixed = new ChannelZapper<>();
        check(mixed.press(1, 0) == 1, "Up goes");
        mixed.press(-1, 100);
        mixed.press(-1, 200);
        check(mixed.received("a", 300) == -1, "Up then Down twice: a Down goes, channel a only held");
        check(mixed.received("b", 400) == -1, "and the second Down");
        check(mixed.received("c", 500) == 0, "the channel it ends on opens");

        ChannelZapper<String> cancel = new ChannelZapper<>();
        cancel.press(1, 0);
        cancel.press(1, 100);
        cancel.press(-1, 200);
        check(cancel.received("x", 300) == 0, "an Up and a Down that cancel out: the arrived channel opens");

        ChannelZapper<String> late = new ChannelZapper<>();
        late.press(1, 0);
        late.press(1, 100);
        late.press(1, 150);
        check(late.received("held", 200) == 1, "a channel arrives while presses wait: held");
        check(late.expire(200 + ChannelZapper.TIMEOUT_MS - 1) == null, "still waiting just before the timeout");
        check("held".equals(late.expire(200 + ChannelZapper.TIMEOUT_MS)),
            "no answer within the timeout: the held channel opens, never a black screen");
        check(!late.isPending(200 + ChannelZapper.TIMEOUT_MS) && late.received("later", 9000) == 0,
            "the dropped presses never go");

        ChannelZapper<String> noPage = new ChannelZapper<>();
        noPage.press(1, 0);
        noPage.press(1, 100);
        check(noPage.received("held", 200) == 1, "held while the next step goes");
        check("held".equals(noPage.giveUp()), "the next step could not be sent: the held channel opens");

        ChannelZapper<String> closed = new ChannelZapper<>();
        closed.press(1, 0);
        closed.press(1, 100);
        closed.received("held", 200);
        closed.reset();
        check(!closed.isPending(300) && closed.expire(99999) == null && closed.giveUp() == null,
            "leaving the channel drops everything: nothing opens it again later");
        System.out.println("Channel zapper checks passed");
    }
}
