package org.tvshell.iptvnator.ui;

import java.util.Locale;
import java.util.Map;

/**
 * The live channel's card (banner L2) in Media3: what the page sends with `nativeChannelInfo`
 * (tv-shell-channel-card.ts), checked again here, plus the sums the card needs (bar, time left,
 * logo size). Pure Java, so it is checked without Android.
 */
final class ChannelCard {
    /** A logo heavier than this is not loaded: the initials show instead. */
    static final int MAX_LOGO_BYTES = 512 * 1024;
    private static final int MAX_TEXT = 200;
    private static final int MAX_LOGO_URL = 2048;
    private static final String[] COLOUR_KEYS = {
        "accent", "onAccent", "accentText", "surface", "text", "textSecondary", "progress",
        "progressRail",
    };

    final String name;
    final String title;
    final String programme;
    /** The channel's number from 1, or 0 when it has none. */
    final long number;
    /** An absolute http(s) address, or "" (then the initials). */
    final String logo;
    final String initials;
    final String epgTitle;
    /** The programme's start and end (ms since 1970), or 0 when unknown. */
    final long epgStart;
    final long epgEnd;
    /**
     * The theme's colours as opaque ARGB, in the order of {@link #COLOUR_KEYS}; null when the page
     * sent none or one is not #RRGGBB: then the dark card of before.
     */
    final int[] colours;

    private ChannelCard(String name, String title, String programme, long number, String logo,
        String initials, String epgTitle, long epgStart, long epgEnd, int[] colours) {
        this.name = name;
        this.title = title;
        this.programme = programme;
        this.number = number;
        this.logo = logo;
        this.initials = initials;
        this.epgTitle = epgTitle;
        this.epgStart = epgStart;
        this.epgEnd = epgEnd;
        this.colours = colours;
    }

    /** The page's card, or null when it has no channel title. */
    static ChannelCard fromPage(Map<?, ?> page) {
        String title = text(page.get("title"));
        if (title.isEmpty()) return null;
        String name = text(page.get("name"));
        if (name.isEmpty()) name = title;
        long start = whole(page.get("epgStart"));
        long end = whole(page.get("epgEnd"));
        if (start <= 0 || end <= start) end = 0;
        if (start < 0) start = 0;
        long number = whole(page.get("number"));
        String initials = text(page.get("initials"));
        return new ChannelCard(name, title, text(page.get("programme")), Math.max(number, 0),
            logoUrl(page.get("logo")), initials.length() <= 2 ? initials : initials.substring(0, 2),
            text(page.get("epgTitle")), start, end, colours(page.get("colours")));
    }

    /**
     * A new stream with only its name (Up/Down), until the page's status for it arrives. The
     * theme's colours of the card before stay ({@code before} may be null): the theme does not
     * change with the channel.
     */
    static ChannelCard named(String name, ChannelCard before) {
        String clean = name == null ? "" : clip(name.trim());
        return new ChannelCard(clean, clean, "", 0, "", initials(clean), "", 0, 0,
            before == null ? null : before.colours);
    }

    /** The same rule as the page's channelInitials: "Example News" → "EN", "Sport" → "SP". */
    static String initials(String name) {
        String rest = name.replaceFirst("^\\s*\\d+\\s*[.)-]\\s+", "");
        StringBuilder out = new StringBuilder();
        String[] words = rest.trim().split("\\s+");
        int kept = 0;
        String only = "";
        for (String word : words) {
            String clean = word.replaceAll("[^\\p{L}\\p{N}]", "");
            if (clean.isEmpty()) continue;
            kept++;
            if (kept == 1) only = clean;
            if (kept <= 2) out.appendCodePoint(clean.codePointAt(0));
        }
        if (kept == 1) {
            out.setLength(0);
            int second = only.offsetByCodePoints(0, Math.min(2, only.codePointCount(0, only.length())));
            out.append(only, 0, second);
        }
        return out.toString().toUpperCase(Locale.ROOT);
    }

    /** "4" or "" for the accent number before the name. */
    String numberText() {
        return number > 0 ? Long.toString(number) : "";
    }

    /** The channel name without the "4. " the title starts with. */
    String nameText() {
        return name.isEmpty() ? title : name;
    }

    /** True when the guide's programme is on at {@code now}: then its bar and time left. */
    boolean onAir(long now) {
        return epgStart > 0 && epgEnd > epgStart && now >= epgStart && now < epgEnd;
    }

    /** How far the programme is at {@code now}, 0 to {@code max}. */
    int progress(long now, int max) {
        if (!onAir(now)) return 0;
        return (int) Math.min(max, (now - epgStart) * max / (epgEnd - epgStart));
    }

    /** Whole minutes left (rounded up, at least 1), or 0 when the programme is not on. */
    long minutesLeft(long now) {
        return onAir(now) ? Math.max(1, (epgEnd - now + 59_999) / 60_000) : 0;
    }

    /**
     * The decoder's inSampleSize for a {@code width}×{@code height} logo shown at {@code target}
     * pixels: the biggest power of two that still keeps both sides at least the target.
     */
    static int sampleSize(int width, int height, int target) {
        if (width <= 0 || height <= 0 || target <= 0) return 1;
        int size = 1;
        while (width / (size * 2) >= target && height / (size * 2) >= target) size *= 2;
        return size;
    }

    /** A logo the server says is heavier than {@link #MAX_LOGO_BYTES} is not downloaded. */
    static boolean logoTooBig(long contentLength) {
        return contentLength > MAX_LOGO_BYTES;
    }

    /**
     * The logo's bytes, or null when it passes {@link #MAX_LOGO_BYTES} (a server that does not
     * say its length) or the reading goes past {@code deadline} (uptime ms by {@code clock}).
     */
    static byte[] readLogo(java.io.InputStream in, long deadline, java.util.function.LongSupplier clock)
        throws java.io.IOException {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream(16 * 1024);
        byte[] chunk = new byte[8 * 1024];
        int read;
        while ((read = in.read(chunk)) != -1) {
            if (out.size() + read > MAX_LOGO_BYTES || clock.getAsLong() > deadline) return null;
            out.write(chunk, 0, read);
        }
        return out.toByteArray();
    }

    private static String text(Object value) {
        return value instanceof String ? clip(((String) value).trim()) : "";
    }

    private static String clip(String value) {
        return value.length() <= MAX_TEXT ? value : value.substring(0, MAX_TEXT);
    }

    /** A whole number from the page's JSON (Long or Double), or 0. */
    private static long whole(Object value) {
        if (value instanceof Long || value instanceof Integer) return ((Number) value).longValue();
        if (value instanceof Double) {
            double d = (Double) value;
            return d == Math.rint(d) && !Double.isInfinite(d) ? (long) d : 0;
        }
        return 0;
    }

    private static String logoUrl(Object value) {
        String url = value instanceof String ? ((String) value).trim() : "";
        if (url.isEmpty() || url.length() > MAX_LOGO_URL) return "";
        String lower = url.toLowerCase(Locale.ROOT);
        if (!lower.startsWith("http://") && !lower.startsWith("https://")) return "";
        for (int i = 0; i < url.length(); i++) {
            char c = url.charAt(i);
            if (c <= ' ' || c == 0x7f) return "";
        }
        return url;
    }

    /** Opaque ARGB for "#RRGGBB", or 0 when it is not one. */
    static int colour(Object value) {
        if (!(value instanceof String)) return 0;
        String text = (String) value;
        if (!text.matches("#[0-9A-Fa-f]{6}")) return 0;
        return 0xFF000000 | Integer.parseInt(text.substring(1), 16);
    }

    private static int[] colours(Object value) {
        if (!(value instanceof Map<?, ?>)) return null;
        Map<?, ?> map = (Map<?, ?>) value;
        int[] out = new int[COLOUR_KEYS.length];
        for (int i = 0; i < COLOUR_KEYS.length; i++) {
            out[i] = colour(map.get(COLOUR_KEYS[i]));
            if (out[i] == 0) return null;
        }
        return out;
    }

    static final int ACCENT = 0;
    static final int ON_ACCENT = 1;
    static final int ACCENT_TEXT = 2;
    static final int SURFACE = 3;
    static final int TEXT = 4;
    static final int TEXT_SECONDARY = 5;
    static final int PROGRESS = 6;
    static final int PROGRESS_RAIL = 7;

    /** The dark card of before (no theme colours): white text on black, in the same order. */
    static final int[] DARK = {
        0xFF3A3A3A, 0xFFFFFFFF, 0xFFFFFFFF, 0xFF000000, 0xFFFFFFFF, 0xFFD9D9D9, 0xFFFFFFFF,
        0xFF595959,
    };

    /** The colours to paint with: the theme's, or the dark card. */
    int[] palette() {
        return colours != null ? colours : DARK;
    }
}
