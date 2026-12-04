package org.tvshell.iptvnator.ui;

public class ChannelZapperTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Channel zapper: " + what);
    }

    public static void main(String[] args) {
        ChannelZapper zapper = new ChannelZapper();
        check(zapper.request(0), "the first Up/Down goes to the web app");
        check(zapper.isPending(10), "a change is on its way");
        check(!zapper.request(300), "a second Up/Down while it is on its way is ignored");
        zapper.settled();
        check(!zapper.isPending(400), "the new channel arrived");
        check(zapper.request(500), "the next Up/Down goes again");
        check(!zapper.request(500 + ChannelZapper.TIMEOUT_MS - 1), "still ignored just before the timeout");
        check(zapper.request(500 + ChannelZapper.TIMEOUT_MS), "after the timeout Up/Down work again");
        System.out.println("Channel zapper checks passed");
    }
}
