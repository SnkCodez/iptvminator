package org.tvshell.iptvnator.ui;

import java.util.Arrays;
import java.util.Collections;

public class SubtitlePrefsTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Subtitle prefs: " + what);
    }

    public static void main(String[] args) {
        SubtitlePrefs plain = SubtitlePrefs.from(100, null, "default", "bottom", "");
        check(plain.foreground == SubtitlePrefs.WHITE, "default colour is white");
        check(plain.background == SubtitlePrefs.TRANSLUCENT_BLACK && !plain.outline, "default box is translucent black");
        check(plain.textFraction() == SubtitlePrefs.DEFAULT_TEXT_FRACTION, "100% is Media3's standard size");
        check(plain.bottomFraction == SubtitlePrefs.DEFAULT_BOTTOM_FRACTION, "at the bottom");

        SubtitlePrefs styled = SubtitlePrefs.from(150, "#ffe94f", "none", "raised", "es");
        check(styled.foreground == 0xFFFFE94F, "the web's yellow");
        check(styled.background == SubtitlePrefs.TRANSPARENT && styled.outline, "no box: outlined text");
        check(Math.abs(styled.textFraction() - SubtitlePrefs.DEFAULT_TEXT_FRACTION * 1.5f) < 1e-6, "150%");
        check(styled.bottomFraction == SubtitlePrefs.RAISED_BOTTOM_FRACTION, "raised");
        check(styled.language.equals("es"), "language kept");

        SubtitlePrefs solid = SubtitlePrefs.from(9999, "red", "solid", "?", "Spanish");
        check(solid.background == SubtitlePrefs.BLACK, "solid box");
        check(solid.sizePercent == 100 && solid.foreground == SubtitlePrefs.WHITE && solid.language.isEmpty(),
            "unexpected values fall back to the default look");

        check(SubtitlePrefs.choose(Collections.emptyList(), "es") == -1, "no tracks");
        check(SubtitlePrefs.choose(Arrays.asList("en", "es-ES", "fr"), "es") == 1, "the preferred language");
        check(SubtitlePrefs.choose(Arrays.asList("fr", "en"), "es") == 1, "else English");
        check(SubtitlePrefs.choose(Arrays.asList("fr", null), "es") == 1, "else the only track without a language");
        check(SubtitlePrefs.choose(Arrays.asList("und", "fr"), "") == 0, "\"und\" is a track without a language");
        check(SubtitlePrefs.choose(Arrays.asList("fr", null, null), "es") == 0, "two without a language: the first track");
        check(SubtitlePrefs.choose(Arrays.asList("de", "fr"), "es") == 0, "nothing matches: the first track, as before");
        System.out.println("Subtitle prefs checks passed");
    }
}
