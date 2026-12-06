package org.tvshell.iptvnator.ui;

import android.content.Intent;

/**
 * Live channel up/down between Media3 and the web app (TV layout). Media3 asks for the previous or
 * next channel ({@link #step}); MainActivity passes that to the web app, which answers with the new
 * stream (`replaceNative`), handed back here to the running Media3 ({@link #replace}). Both run on
 * the main thread; each side registers while it is alive.
 */
final class NativeChannelBus {
    interface StepListener {
        void step(String direction);
    }

    interface ReplaceListener {
        void replace(Intent stream);
    }

    interface InfoListener {
        void info(String title, String programme);
    }

    private static StepListener stepListener;
    private static ReplaceListener replaceListener;
    private static InfoListener infoListener;

    static void listenForInfo(InfoListener listener) {
        infoListener = listener;
    }

    /** The live page's channel and current programme, for Media3's channel strip. */
    static void info(String title, String programme) {
        if (infoListener != null) infoListener.info(title, programme);
    }

    private NativeChannelBus() {
    }

    static void listenForSteps(StepListener listener) {
        stepListener = listener;
    }

    static void listenForReplacements(ReplaceListener listener) {
        replaceListener = listener;
    }

    /** Media3: Up ("up") or Down ("down"). False when nobody can pick the channel. */
    static boolean step(String direction) {
        if (stepListener == null) return false;
        stepListener.step(direction);
        return true;
    }

    /** The web app's next channel for the running Media3. False when none is running. */
    static boolean replace(Intent stream) {
        if (replaceListener == null) return false;
        replaceListener.replace(stream);
        return true;
    }
}
