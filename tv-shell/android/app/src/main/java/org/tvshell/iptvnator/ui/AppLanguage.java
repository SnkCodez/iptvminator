package org.tvshell.iptvnator.ui;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * The app's language, sent by the page with each stream (`uiLanguage`, its {@code <html lang>}):
 * Media3's own texts ("Press Back again to exit") follow it, not the TV's Android language,
 * which may be another one. Only a plain language tag is taken ("es", "pt-BR"); anything else,
 * or none, keeps the system's. Pure Java, so it is checked without Android.
 */
final class AppLanguage {
    private static final Pattern TAG = Pattern.compile("[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})?");

    private AppLanguage() {}

    /** The tag the page sent, if it is a plain language tag; "" otherwise. */
    static String tag(String raw) {
        String value = raw == null ? "" : raw.trim();
        return TAG.matcher(value).matches() ? value : "";
    }

    /** The locale for Media3's texts: the app's, or {@code system} when there is none. */
    static Locale locale(String raw, Locale system) {
        String tag = tag(raw);
        return tag.isEmpty() ? system : Locale.forLanguageTag(tag);
    }
}
