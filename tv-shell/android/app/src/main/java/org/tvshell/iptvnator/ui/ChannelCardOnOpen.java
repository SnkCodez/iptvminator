package org.tvshell.iptvnator.ui;

/**
 * The channel card (banner L2) when Media3 opens a live channel, the first time and on coming
 * back from the guide or the list. The page sends the card right after asking for the player,
 * before the player listens ({@link NativeChannelBus}): the card is kept here and the opening
 * player takes it once, if it is that channel's and recent. Without one, the card opens with the
 * channel's name alone, as on Up/Down, until the page's arrives. A movie, an episode or a player
 * rebuilt by Android (its saved state) shows none. Pure Java, so it is checked without Android.
 */
final class ChannelCardOnOpen {
    /** A card older than this is another opening's. */
    static final long FRESH_MS = 10_000;

    private ChannelCard kept;
    private long keptAt;

    /**
     * Each card the page sends, listened to or not. keep and take are synchronized: today both
     * run on the main thread (the page's messages arrive through addWebMessageListener, which
     * calls back on it), but a card must never be read half written nor handed out twice if one
     * day they do not.
     */
    synchronized void keep(ChannelCard card, long now) {
        if (card == null) return;
        kept = card;
        keptAt = now;
    }

    /** Whether a player opening now shows the card: a live channel in the TV layout, not rebuilt. */
    static boolean shows(boolean live, boolean tvLayout, boolean rebuilt, String title) {
        return live && tvLayout && !rebuilt && title != null && !title.trim().isEmpty();
    }

    /**
     * The card for the player opening live channel {@code title} at {@code now}: the kept one when
     * it is that channel's and recent, else its name alone ({@code before}'s colours, as
     * {@link ChannelCard#named}). The kept card is taken: it serves one opening only, even when
     * two callers ask at once (it is read and cleared under the same lock).
     */
    synchronized ChannelCard take(String title, long now) {
        String clean = title == null ? "" : title.trim();
        ChannelCard card = kept;
        boolean fresh = card != null && now - keptAt >= 0 && now - keptAt <= FRESH_MS;
        kept = null;
        if (fresh && sameChannel(card, clean)) return card;
        return ChannelCard.named(clean, fresh ? card : null);
    }

    /** The page's card names the channel as "4. Name" or "Name"; the player's request as "Name". */
    static boolean sameChannel(ChannelCard card, String title) {
        if (card == null || title.isEmpty()) return false;
        if (title.equals(card.name) || title.equals(card.title)) return true;
        int dot = card.title.indexOf(". ");
        return card.title.matches("\\d+\\. .*") && card.title.substring(dot + 2).equals(title);
    }
}
