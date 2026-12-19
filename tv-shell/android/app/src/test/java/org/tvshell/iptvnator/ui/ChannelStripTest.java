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

        // Up in Media3: the page's status ("4. Name" and programme) arrives, then the new stream
        // with only the name. The name alone never takes away the same channel's number.
        ChannelStrip same = new ChannelStrip();
        same.update("3. Example News", "Morning show", 0);
        same.update("4. Example Sports", "Match · 20:00–22:00", 1000);
        same.stream("Example Sports", 1001);
        check(same.text().equals("4. Example Sports\nMatch · 20:00–22:00"),
            "the stream's name keeps the number and programme already shown (" + same.text() + ")");

        // The new stream first, its status later: the old channel's number never shows with it.
        ChannelStrip other = new ChannelStrip();
        other.update("3. Example News", "Morning show", 0);
        check(other.stream("Example Sports", 1000), "another channel shows the strip at once");
        check(other.text().equals("Example Sports"),
            "only the new name, without the old number or programme (" + other.text() + ")");
        other.update("4. Example Sports", "Match", 1100);
        check(other.text().equals("4. Example Sports\nMatch"), "then its own number and programme");

        // A name that only ends like the shown one is another channel.
        ChannelStrip similar = new ChannelStrip();
        similar.update("7. Example News 2", "", 0);
        similar.stream("News 2", 100);
        check(similar.text().equals("News 2"), "\"Example News 2\" is not \"News 2\"");
        System.out.println("Channel strip checks passed");
    }
}
