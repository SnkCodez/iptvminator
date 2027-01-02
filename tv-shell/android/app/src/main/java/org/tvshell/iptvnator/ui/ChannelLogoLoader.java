package org.tvshell.iptvnator.ui;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.LruCache;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;

/**
 * The channel card's logo in Media3: downloaded in the background (3 s to connect, 3 s per read,
 * 6 s for the whole body), at most {@link ChannelCard#MAX_LOGO_BYTES}, shrunk while decoding to
 * the circle's size, and kept in a small memory cache (nothing on disk). Only the latest request
 * is answered: asking for another channel's logo cancels the ones before and closes their
 * connections, so a logo never shows on another channel and a slow one never holds up the next.
 * Connections are only ever closed off the main thread (closing HTTPS sends data). Any failure
 * answers null (the initials), and that logo is not asked for again on the same channel
 * (ChannelLogoWork). The threads: ChannelLogoWork. Addresses and hosts are never logged.
 */
final class ChannelLogoLoader {
    interface Result {
        /** On the main thread; null: no logo (the initials). */
        void logo(Bitmap logo);
    }

    private static final int CONNECT_MS = 3000;
    private static final int READ_MS = 3000;
    private static final int BODY_MS = 6000;

    /** The download and closer threads, and the logo that failed. */
    private final ChannelLogoWork work = new ChannelLogoWork();
    private final Handler main = new Handler(Looper.getMainLooper());
    /** At most 2 MB of decoded logos, measured in the bitmaps' bytes. */
    private final LruCache<String, Bitmap> cache = new LruCache<String, Bitmap>(2 * 1024 * 1024) {
        @Override
        protected int sizeOf(String key, Bitmap value) {
            return value.getByteCount();
        }
    };
    /** Each running download's connection, by its request number. */
    private final Map<Integer, HttpURLConnection> open = new ConcurrentHashMap<>();
    private final int targetPx;
    /** Counts requests (written on the main thread): an answer for an older one is dropped. */
    private volatile int generation;
    /** The address being downloaded, and who gets it (main thread). */
    private String pendingUrl;
    private Result pendingResult;

    ChannelLogoLoader(int targetPx) {
        this.targetPx = targetPx;
    }

    /**
     * On the main thread: {@code channel}'s logo at {@code url} ("" for none), answered once by
     * {@code result}. The same address still downloading keeps going (a repaint of the same
     * channel); one that failed for this channel answers null at once (the initials).
     */
    void load(String channel, String url, Result result) {
        if (pendingUrl != null && pendingUrl.equals(url)) {
            pendingResult = result;
            return;
        }
        cancel();
        if (url == null || url.isEmpty() || !work.worthAsking(channel, url)) {
            result.logo(null);
            return;
        }
        Bitmap cached = cache.get(url);
        if (cached != null) {
            result.logo(cached);
            return;
        }
        int mine = generation;
        pendingUrl = url;
        pendingResult = result;
        try {
            work.downloads.execute(() -> {
                Bitmap logo = download(url, mine);
                main.post(() -> answer(mine, channel, url, logo));
            });
        } catch (RejectedExecutionException busy) {
            // All threads busy (or closed): the initials for now. Not a failed logo: the next
            // repaint of this channel may ask again.
            pendingUrl = null;
            pendingResult = null;
            result.logo(null);
        }
    }

    /** On the main thread: the requests before get no answer and their connections close. */
    void cancel() {
        generation++;
        pendingUrl = null;
        pendingResult = null;
        closeOlder(generation);
    }

    /**
     * Leaving Media3 (finish or onDestroy; twice is harmless): the downloads stop, their
     * connections close in the background, no thread stays alive and the cache is emptied.
     */
    void close() {
        generation++;
        pendingUrl = null;
        pendingResult = null;
        closeOlder(Integer.MAX_VALUE);
        work.close();
        cache.evictAll();
    }

    /** Closes, in the background, the connections of requests before {@code latest}. */
    private void closeOlder(int latest) {
        List<HttpURLConnection> stale = new ArrayList<>();
        for (Map.Entry<Integer, HttpURLConnection> entry : open.entrySet()) {
            if (entry.getKey() < latest && open.remove(entry.getKey(), entry.getValue())) {
                stale.add(entry.getValue());
            }
        }
        if (stale.isEmpty()) return;
        try {
            work.closer.execute(() -> {
                for (HttpURLConnection connection : stale) disconnect(connection);
            });
        } catch (RejectedExecutionException closed) {
            // Already closed: each download's own thread disconnects it when it ends.
        }
    }

    private static void disconnect(HttpURLConnection connection) {
        try {
            connection.disconnect();
        } catch (RuntimeException ignored) {
            // Nothing is logged (it would carry the address).
        }
    }

    private void answer(int mine, String channel, String url, Bitmap logo) {
        if (mine != generation || pendingResult == null) return;
        Result result = pendingResult;
        pendingUrl = null;
        pendingResult = null;
        if (logo != null) cache.put(url, logo);
        else work.failed(channel, url);
        result.logo(logo);
    }

    /** On a download thread: the logo, or null on any failure or when it is no longer wanted. */
    private Bitmap download(String address, int mine) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(address).openConnection();
            connection.setConnectTimeout(CONNECT_MS);
            connection.setReadTimeout(READ_MS);
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept", "image/*");
            open.put(mine, connection);
            // Cancelled meanwhile: closeOlder may have run before the put.
            if (mine != generation) return null;
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) return null;
            if (ChannelCard.logoTooBig(connection.getContentLengthLong())) return null;
            long deadline = SystemClock.uptimeMillis() + BODY_MS;
            byte[] bytes;
            try (InputStream in = connection.getInputStream()) {
                bytes = ChannelCard.readLogo(in, deadline, SystemClock::uptimeMillis);
            }
            if (bytes == null || mine != generation) return null;
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;
            BitmapFactory.Options decode = new BitmapFactory.Options();
            decode.inSampleSize = ChannelCard.sampleSize(bounds.outWidth, bounds.outHeight, targetPx);
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, decode);
        } catch (Exception | OutOfMemoryError ignored) {
            // Any failure: the initials. Nothing is logged (it would carry the address).
            return null;
        } finally {
            // On this download thread, never the main one.
            if (connection != null) {
                open.remove(mine, connection);
                disconnect(connection);
            }
        }
    }
}
