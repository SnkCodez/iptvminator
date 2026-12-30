package org.tvshell.iptvnator.ui;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;

public class ChannelLogoWorkTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Channel logo work: " + what);
    }

    private static boolean refused(java.util.concurrent.Executor executor) {
        try {
            executor.execute(() -> { });
            return false;
        } catch (RejectedExecutionException expected) {
            return true;
        }
    }

    public static void main(String[] args) throws InterruptedException {
        // A logo that failed is not asked for again on the same channel.
        ChannelLogoWork work = new ChannelLogoWork();
        String logo = "https://logos.example.test/news.png";
        check(work.worthAsking("4. Example News", logo), "a new logo is asked for");
        work.failed("4. Example News", logo);
        check(!work.worthAsking("4. Example News", logo), "not again for the same channel's card");
        check(work.worthAsking("4. Example News", "https://logos.example.test/other.png"),
            "another address on the same channel is asked for");
        work.failed("4. Example News", logo);
        check(work.worthAsking("5. Example Sports", "https://logos.example.test/sports.png"),
            "another channel is asked for");
        check(work.worthAsking("4. Example News", logo), "and back on the first channel it is tried again");

        // Idle threads end by themselves.
        check(work.closer.allowsCoreThreadTimeOut() && work.closer.getKeepAliveTime(TimeUnit.SECONDS) == 10,
            "the closer's idle thread ends after 10 s");
        check(work.downloads.getCorePoolSize() == 0 && work.downloads.getKeepAliveTime(TimeUnit.SECONDS) == 10,
            "the download threads end after 10 s idle");

        // Three downloads at once, none waiting: the fourth is refused (the initials).
        CountDownLatch hold = new CountDownLatch(1);
        CountDownLatch started = new CountDownLatch(ChannelLogoWork.THREADS);
        for (int i = 0; i < ChannelLogoWork.THREADS; i++) {
            work.downloads.execute(() -> {
                started.countDown();
                try {
                    hold.await();
                } catch (InterruptedException ignored) {
                    Thread.currentThread().interrupt();
                }
            });
        }
        check(started.await(5, TimeUnit.SECONDS), "three downloads run at once");
        check(refused(work.downloads), "a fourth one is refused, not queued");
        hold.countDown();

        // Leaving Media3: both stop and take no more work.
        CountDownLatch slow = new CountDownLatch(1);
        ChannelLogoWork leaving = new ChannelLogoWork();
        leaving.downloads.execute(() -> {
            try {
                Thread.sleep(60_000);
            } catch (InterruptedException stopped) {
                slow.countDown();
            }
        });
        leaving.close();
        check(slow.await(5, TimeUnit.SECONDS), "a running download is interrupted");
        check(leaving.downloads.isShutdown() && leaving.closer.isShutdown(), "both are shut down");
        check(refused(leaving.downloads) && refused(leaving.closer), "and refuse more work");
        check(leaving.downloads.awaitTermination(5, TimeUnit.SECONDS)
            && leaving.closer.awaitTermination(5, TimeUnit.SECONDS), "no thread stays alive");
        leaving.close();
        check(true, "closing twice is harmless");
        work.close();
        System.out.println("Channel logo work checks passed");
    }
}
