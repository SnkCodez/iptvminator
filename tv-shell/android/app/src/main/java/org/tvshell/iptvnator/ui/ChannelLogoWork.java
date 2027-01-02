package org.tvshell.iptvnator.ui;

import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * The channel logo's threads and its memory of a failed logo, for {@link ChannelLogoLoader}.
 * Pure Java, so it is checked without Android.
 *
 * <ul>
 *   <li>Downloads: up to {@link #THREADS} at once and none waiting in a queue (a slow logo never
 *       holds up the next channel's; when all are busy the new one is refused).</li>
 *   <li>Closer: one thread that closes cancelled downloads' connections off the main thread.</li>
 * </ul>
 * Both end their idle threads after {@link #IDLE_SECONDS}; {@link #close} stops them for good.
 */
final class ChannelLogoWork {
    static final int THREADS = 3;
    static final long IDLE_SECONDS = 10;

    final ThreadPoolExecutor downloads = new ThreadPoolExecutor(0, THREADS, IDLE_SECONDS,
        TimeUnit.SECONDS, new SynchronousQueue<>(), runnable -> thread(runnable, "channel-logo"));
    final ThreadPoolExecutor closer = new ThreadPoolExecutor(1, 1, IDLE_SECONDS, TimeUnit.SECONDS,
        new LinkedBlockingQueue<>(), runnable -> thread(runnable, "channel-logo-close"));

    /** The last logo that failed and the channel it was for (main thread). */
    private String failedChannel;
    private String failedUrl;

    ChannelLogoWork() {
        closer.allowCoreThreadTimeOut(true);
    }

    private static Thread thread(Runnable runnable, String name) {
        Thread thread = new Thread(runnable, name);
        thread.setDaemon(true);
        thread.setPriority(Thread.MIN_PRIORITY);
        return thread;
    }

    /**
     * Whether to download {@code url} for {@code channel}: not again the logo that failed for the
     * same channel (its card keeps the initials). Another channel forgets it: the logo may be
     * tried again later.
     */
    boolean worthAsking(String channel, String url) {
        if (failedUrl == null) return true;
        if (!failedChannel.equals(channel)) {
            failedChannel = null;
            failedUrl = null;
            return true;
        }
        return !failedUrl.equals(url);
    }

    /** {@code url} gave no logo for {@code channel}. */
    void failed(String channel, String url) {
        failedChannel = channel == null ? "" : channel;
        failedUrl = url;
    }

    /** Leaving Media3: no more downloads, the running ones stop, queued closes still run. */
    void close() {
        downloads.shutdownNow();
        closer.shutdown();
    }
}
