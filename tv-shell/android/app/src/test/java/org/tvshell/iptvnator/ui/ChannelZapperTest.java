package org.tvshell.iptvnator.ui;

public class ChannelZapperTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Channel zapper: " + what);
    }

    public static void main(String[] args) {
        ChannelZapper zapper = new ChannelZapper();
        check(zapper.press(1, 0) == 1, "the first Up goes to the web app at once");
        check(zapper.isPending(10), "a change is on its way");
        check(zapper.press(1, 150) == 0, "a second Up while it is on its way waits");
        check(zapper.press(1, 300) == 0, "and so does a third");
        check(zapper.settled(400) == 1, "when the new channel arrives, the next Up goes");
        check(zapper.isPending(410), "one change at a time: it is on its way");
        check(zapper.settled(500) == 1, "then the last Up");
        check(zapper.settled(600) == 0, "nothing more to send: three presses, three channels");
        check(!zapper.isPending(600), "no change on its way");

        ChannelZapper mixed = new ChannelZapper();
        check(mixed.press(1, 0) == 1, "Up goes");
        mixed.press(-1, 100);
        mixed.press(-1, 200);
        check(mixed.settled(300) == -1, "Up then Down twice: a Down goes");
        check(mixed.settled(400) == -1, "and the second Down: one channel before the first");
        check(mixed.settled(500) == 0, "and nothing after it");

        ChannelZapper cancel = new ChannelZapper();
        cancel.press(1, 0);
        cancel.press(1, 100);
        cancel.press(-1, 200);
        check(cancel.settled(300) == 0, "an Up and a Down that cancel out send nothing");

        ChannelZapper late = new ChannelZapper();
        late.press(1, 0);
        late.press(1, 100);
        check(late.press(-1, ChannelZapper.TIMEOUT_MS) == -1,
            "no answer within the timeout: the waiting presses are dropped and this one goes");
        check(late.settled(ChannelZapper.TIMEOUT_MS + 50) == 0, "the dropped presses never go");

        ChannelZapper closed = new ChannelZapper();
        closed.press(1, 0);
        closed.press(1, 100);
        closed.reset();
        check(!closed.isPending(200) && closed.settled(200) == 0,
            "leaving the channel drops what was waiting: nothing opens it again later");
        System.out.println("Channel zapper checks passed");
    }
}
