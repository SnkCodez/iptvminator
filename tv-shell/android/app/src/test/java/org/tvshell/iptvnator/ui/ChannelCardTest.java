package org.tvshell.iptvnator.ui;

import java.util.HashMap;
import java.util.Map;

public class ChannelCardTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Channel card: " + what);
    }

    private static Map<String, Object> colours() {
        Map<String, Object> colours = new HashMap<>();
        colours.put("accent", "#E07AA8");
        colours.put("onAccent", "#1B1633");
        colours.put("accentText", "#6F4064");
        colours.put("surface", "#F7CBA5");
        colours.put("text", "#1B1633");
        colours.put("textSecondary", "#4B3A7A");
        colours.put("progress", "#6F4064");
        colours.put("progressRail", "#DDB597");
        return colours;
    }

    /** The page's example message (invented data), as Json.parse gives it. */
    private static Map<String, Object> page() {
        Map<String, Object> page = new HashMap<>();
        page.put("name", "Example News");
        page.put("title", "4. Example News");
        page.put("programme", "Morning show · 08:00–10:00");
        page.put("number", 4L);
        page.put("logo", "https://logos.example.test/news.png");
        page.put("initials", "EN");
        page.put("epgTitle", "Morning show");
        page.put("epgStart", 1_796_544_000_000L);
        page.put("epgEnd", 1_796_551_200_000L);
        page.put("colours", colours());
        return page;
    }

    public static void main(String[] args) {
        ChannelCard card = ChannelCard.fromPage(page());
        check(card != null, "the page's card is read");
        check(card.numberText().equals("4") && card.nameText().equals("Example News"), "number and name");
        check(card.logo.equals("https://logos.example.test/news.png"), "the logo address");
        check(card.initials.equals("EN"), "the page's initials");
        check(card.colours != null && card.colours[ChannelCard.SURFACE] == 0xFFF7CBA5
            && card.colours[ChannelCard.PROGRESS_RAIL] == 0xFFDDB597, "the theme colours, opaque");
        check(card.palette() == card.colours, "a themed card paints with its colours");

        // The bar and the time left: 08:00–10:00, now 08:30.
        long start = 1_796_544_000_000L;
        check(card.onAir(start + 30 * 60_000), "on at 08:30");
        check(card.progress(start + 30 * 60_000, 1000) == 250, "a quarter of the bar at 08:30");
        check(card.minutesLeft(start + 30 * 60_000) == 90, "90 min left at 08:30");
        check(card.minutesLeft(start + 119 * 60_000 + 30_000) == 1, "under a minute left shows 1");
        check(!card.onAir(start - 1) && card.progress(start - 1, 1000) == 0, "not on before the start");
        check(!card.onAir(start + 120 * 60_000) && card.minutesLeft(start + 120 * 60_000) == 0,
            "not on from the end: no bar, no time left");

        // What can be missing.
        Map<String, Object> bare = new HashMap<>();
        bare.put("title", "Example Sports");
        ChannelCard plain = ChannelCard.fromPage(bare);
        check(plain != null && plain.nameText().equals("Example Sports") && plain.numberText().isEmpty(),
            "only a title: the name, no number");
        check(plain.logo.isEmpty() && plain.colours == null && plain.palette() == ChannelCard.DARK,
            "no logo, no colours: the dark card");
        check(!plain.onAir(System.currentTimeMillis()), "no guide: no bar");
        check(ChannelCard.fromPage(new HashMap<>()) == null, "no title: no card");

        Map<String, Object> bad = page();
        bad.put("number", 2.5);
        bad.put("epgEnd", 1_796_544_000_000L);
        bad.put("logo", "javascript:alert(1)");
        ChannelCard odd = ChannelCard.fromPage(bad);
        check(odd.numberText().isEmpty(), "a number that is not whole is not shown");
        check(odd.epgEnd == 0 && !odd.onAir(1_796_544_000_001L), "an end not after the start: no bar");
        check(odd.logo.isEmpty(), "only http(s) logos");
        bad.put("logo", "http://logos.example.test/a b.png");
        check(ChannelCard.fromPage(bad).logo.isEmpty(), "no spaces in a logo address");
        bad.put("logo", "HTTP://logos.example.test/a.png");
        check(!ChannelCard.fromPage(bad).logo.isEmpty(), "the scheme in capitals is still http");
        StringBuilder longUrl = new StringBuilder("https://logos.example.test/");
        while (longUrl.length() <= 2048) longUrl.append('x');
        bad.put("logo", longUrl.toString());
        check(ChannelCard.fromPage(bad).logo.isEmpty(), "a logo address over 2048 characters");

        // One colour that is not #RRGGBB: the whole dark card, never half a theme.
        Map<String, Object> half = page();
        Map<String, Object> wrong = colours();
        wrong.put("progress", "rgb(1, 2, 3)");
        half.put("colours", wrong);
        check(ChannelCard.fromPage(half).colours == null, "a bad colour: the dark card");
        wrong.put("progress", "#12345");
        check(ChannelCard.fromPage(half).colours == null, "a short colour: the dark card");
        wrong.remove("progress");
        check(ChannelCard.fromPage(half).colours == null, "a missing colour: the dark card");
        check(ChannelCard.colour("#000000") == 0xFF000000, "black is a colour too");

        // A stream with only its name (Up/Down), before its status.
        ChannelCard named = ChannelCard.named("Example Sports", card);
        check(named.initials.equals("ES") && named.numberText().isEmpty() && named.logo.isEmpty(),
            "the name alone: its initials, no number, no logo (never the channel before's)");
        check(named.programme.isEmpty() && !named.onAir(start + 60_000), "nor its programme or bar");
        check(named.colours == card.colours, "the theme's colours stay (no dark flash on Up/Down)");
        check(ChannelCard.named("Example Sports", null).colours == null, "the first one: the dark card");

        // The same initials as the page (tv-shell-channel-card.ts).
        check(ChannelCard.initials("Example News HD").equals("EN"), "two words");
        check(ChannelCard.initials("Telemundo").equals("TE"), "one word: its first two");
        check(ChannelCard.initials("24 Horas").equals("2H"), "digits count");
        check(ChannelCard.initials("4. Canal Uno").equals("CU"), "a leading list number does not");
        check(ChannelCard.initials("  ¡Música!  ").equals("MÚ"), "signs do not count");
        check(ChannelCard.initials("Ñandú TV").equals("ÑT"), "letters beyond A–Z");
        check(ChannelCard.initials("+++").isEmpty() && ChannelCard.initials("").isEmpty(), "nothing left");

        // The logo's size: shrunk while decoding, never below the circle.
        check(ChannelCard.sampleSize(112, 112, 112) == 1, "already the size");
        check(ChannelCard.sampleSize(512, 512, 112) == 4, "512 px for 112 px: a quarter");
        check(ChannelCard.sampleSize(1024, 256, 112) == 2, "the short side decides");
        check(ChannelCard.sampleSize(4000, 3000, 112) == 16, "a huge logo: 16");
        check(ChannelCard.sampleSize(80, 80, 112) == 1, "smaller than the circle: as it is");
        check(ChannelCard.sampleSize(0, 100, 112) == 1 && ChannelCard.sampleSize(100, 100, 0) == 1,
            "unknown sizes: as it is");

        // The weight cut.
        check(!ChannelCard.logoTooBig(-1), "an unknown length is read (and cut while reading)");
        check(!ChannelCard.logoTooBig(512 * 1024), "512 KB is allowed");
        check(ChannelCard.logoTooBig(512 * 1024 + 1), "one byte more is not");
        try {
            byte[] exact = ChannelCard.readLogo(new java.io.ByteArrayInputStream(new byte[512 * 1024]),
                Long.MAX_VALUE, () -> 0L);
            check(exact != null && exact.length == 512 * 1024, "512 KB without a length is read whole");
            check(ChannelCard.readLogo(new java.io.ByteArrayInputStream(new byte[512 * 1024 + 1]),
                Long.MAX_VALUE, () -> 0L) == null, "one byte more is cut while reading");
            long[] now = {0};
            check(ChannelCard.readLogo(new java.io.ByteArrayInputStream(new byte[64 * 1024]), 5,
                () -> now[0]++) == null, "a reading past the deadline is dropped");
        } catch (java.io.IOException e) {
            throw new AssertionError(e);
        }
        System.out.println("Channel card checks passed");
    }
}
