package org.tvshell.iptvnator.ui;

/**
 * Media3's channel strip on a live channel (TV layout): "4. Channel" and the current programme
 * from the live page's guide. It shows for {@link #SHOW_MS} when the channel or its programme
 * changes (Up/Down) and when a key shows the hidden controls; the same text again does not
 * bring it back. Pure Java, so it is checked without Android.
 */
final class ChannelStrip {
    static final long SHOW_MS = 5000;

    private String title = "";
    private String programme = "";
    private long until;

    /** The page's latest channel and programme at {@code now}: true when the strip should show. */
    boolean update(String nextTitle, String nextProgramme, long now) {
        String cleanTitle = nextTitle == null ? "" : nextTitle.trim();
        String cleanProgramme = nextProgramme == null ? "" : nextProgramme.trim();
        boolean changed = !cleanTitle.equals(title) || !cleanProgramme.equals(programme);
        title = cleanTitle;
        programme = cleanProgramme;
        if (changed && !title.isEmpty()) until = now + SHOW_MS;
        return changed && !title.isEmpty();
    }

    /** The hidden controls came back (OK): the strip shows again, if there is one. */
    boolean reveal(long now) {
        if (title.isEmpty()) return false;
        until = now + SHOW_MS;
        return true;
    }

    boolean visible(long now) {
        return !title.isEmpty() && now < until;
    }

    /** One or two lines: the channel, then its programme when the guide has one. */
    String text() {
        return programme.isEmpty() ? title : title + "\n" + programme;
    }
}
