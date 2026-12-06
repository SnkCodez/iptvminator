package org.tvshell.iptvnator.ui;

import java.util.List;
import java.util.Locale;

/**
 * The subtitle look and language the web app sends with a stream (the same preference as its
 * web player's: size, colour, background, position, language), as Media3 needs them, and which
 * text track to turn on. Pure Java, so it is checked without Android; colours are ARGB ints.
 */
final class SubtitlePrefs {
    /** Media3's SubtitleView.DEFAULT_TEXT_SIZE_FRACTION and DEFAULT_BOTTOM_PADDING_FRACTION. */
    static final float DEFAULT_TEXT_FRACTION = 0.0533f;
    static final float DEFAULT_BOTTOM_FRACTION = 0.08f;
    static final float RAISED_BOTTOM_FRACTION = 0.2f;

    static final int WHITE = 0xFFFFFFFF;
    static final int TRANSPARENT = 0x00000000;
    static final int TRANSLUCENT_BLACK = 0xB3000000;
    static final int BLACK = 0xFF000000;

    final int sizePercent;
    final int foreground;
    final int background;
    /** No box: an outline keeps the text readable. */
    final boolean outline;
    final float bottomFraction;
    final String language;

    private SubtitlePrefs(int sizePercent, int foreground, String background, boolean raised, String language) {
        this.sizePercent = sizePercent;
        this.foreground = foreground;
        this.outline = "none".equals(background);
        this.background = outline ? TRANSPARENT : "solid".equals(background) ? BLACK : TRANSLUCENT_BLACK;
        this.bottomFraction = raised ? RAISED_BOTTOM_FRACTION : DEFAULT_BOTTOM_FRACTION;
        this.language = language;
    }

    /** From the web app's values; anything unexpected falls back to the default look. */
    static SubtitlePrefs from(int sizePercent, String color, String background, String position, String language) {
        int size = sizePercent < 25 || sizePercent > 400 ? 100 : sizePercent;
        int foreground = WHITE;
        if (color != null && color.matches("#[0-9a-fA-F]{6}")) {
            foreground = 0xFF000000 | Integer.parseInt(color.substring(1), 16);
        }
        String box = "none".equals(background) || "solid".equals(background) ? background : "default";
        String lang = language != null && language.matches("[a-z]{2,3}") ? language : "";
        return new SubtitlePrefs(size, foreground, box, "raised".equals(position), lang);
    }

    float textFraction() {
        return DEFAULT_TEXT_FRACTION * sizePercent / 100f;
    }

    /**
     * The text track to turn on, by index among the usable tracks ({@code languages}: each track's
     * language, null or "und" when it has none): the preferred language, else English, else the
     * only track without a language, else the first. -1 when there is none.
     */
    static int choose(List<String> languages, String preferred) {
        if (languages.isEmpty()) return -1;
        int match = indexOf(languages, preferred);
        if (match >= 0) return match;
        match = indexOf(languages, "en");
        if (match >= 0) return match;
        int unknown = -1;
        for (int i = 0; i < languages.size(); i++) {
            if (base(languages.get(i)).isEmpty()) {
                if (unknown >= 0) {
                    unknown = -1;
                    break;
                }
                unknown = i;
            }
        }
        return unknown >= 0 ? unknown : 0;
    }

    private static int indexOf(List<String> languages, String wanted) {
        String target = base(wanted);
        if (target.isEmpty()) return -1;
        for (int i = 0; i < languages.size(); i++) {
            if (base(languages.get(i)).equals(target)) return i;
        }
        return -1;
    }

    /** "es-ES" → "es", "spa" → "spa" (Media3 already turns most into two letters), "und" → "". */
    static String base(String language) {
        if (language == null) return "";
        String value = language.toLowerCase(Locale.ROOT);
        int dash = value.indexOf('-');
        if (dash > 0) value = value.substring(0, dash);
        return "und".equals(value) ? "" : value;
    }
}
