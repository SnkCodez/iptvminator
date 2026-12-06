package org.tvshell.iptvnator.ui;

public class ChannelStripTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Channel strip: " + what);
    }

    public static void main(String[] args) {
        ChannelStrip strip = new ChannelStrip();
        check(!strip.reveal(0), "nothing to show before the page sends a channel");
        check(strip.update("4. Example News", "Morning show · 08:00–09:00", 0), "a new channel shows the strip");
        check(strip.text().equals("4. Example News\nMorning show · 08:00–09:00"), "channel, then programme");
        check(strip.visible(4999), "for 5 s");
        check(!strip.visible(5000), "then it goes");
        check(!strip.update("4. Example News", "Morning show · 08:00–09:00", 6000),
            "the same channel and programme again do not bring it back");
        check(strip.update("4. Example News", "News · 09:00–10:00", 7000), "a new programme shows it");
        check(strip.update("5. Example Sports", "", 8000), "Up/Down to another channel shows it");
        check(strip.text().equals("5. Example Sports"), "without a guide, only the channel");
        check(strip.reveal(20_000) && strip.visible(24_000), "OK on the hidden controls shows it again");
        check(!strip.update("", "", 30_000), "no channel, no strip");
        System.out.println("Channel strip checks passed");
    }
}
