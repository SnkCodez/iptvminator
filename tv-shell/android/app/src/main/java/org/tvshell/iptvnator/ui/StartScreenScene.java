package org.tvshell.iptvnator.ui;

/**
 * Day or Night for the TV app's native start screen, as the page last reported it
 * (assets/tvshell/splash-signal.js, ["splashScene", "day" | "night"]). The page's own choice
 * lives in its storage, which Android cannot read before the WebView starts, so the shell keeps
 * a copy for the next start. Night unless the copy says Day, as in the page. Pure Java, so it
 * is checked without Android.
 */
final class StartScreenScene {
    static final String DAY = "day";
    static final String NIGHT = "night";

    private StartScreenScene() {}

    /** The page's report as a scene, or null when it is not one. */
    static String fromPage(Object value) {
        if (DAY.equals(value)) return DAY;
        if (NIGHT.equals(value)) return NIGHT;
        return null;
    }

    /** The saved copy as a scene: Night unless it says Day (missing or unknown is Night). */
    static boolean isDay(String saved) {
        return DAY.equals(saved);
    }
}
