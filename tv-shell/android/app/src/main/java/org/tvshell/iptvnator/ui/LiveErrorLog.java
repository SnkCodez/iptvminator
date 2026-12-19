package org.tvshell.iptvnator.ui;

import java.util.regex.Pattern;
import org.tvshell.iptvnator.backend.DiagnosticRedactor;

/**
 * The logcat lines (tag TvShell, "[live] ...") for a live channel's errors and stalls in Media3.
 * Media3's own logging is off (its exceptions can carry signed stream URLs), so these lines are
 * the only record of why a channel stopped. Fixed words only: the error code's name and number,
 * an HTTP status number and the causes' class names; never a message, an address or a channel's
 * name. Everything still passes through DiagnosticRedactor.
 */
final class LiveErrorLog {
    /** Shorter stalls are ordinary buffering. */
    static final long STALL_MS = 5000;
    private static final int MAX_CAUSES = 4;
    private static final Pattern CODE_NAME = Pattern.compile("ERROR_CODE_[A-Z0-9_]{1,60}");

    private LiveErrorLog() {}

    /** "media3 error ERROR_CODE_... (2002) [http 503] [cause IOException < SocketTimeoutException]" */
    static String error(String codeName, int code, int httpStatus, Throwable cause) {
        StringBuilder line = new StringBuilder("media3 error ")
            .append(codeName != null && CODE_NAME.matcher(codeName).matches() ? codeName : "UNKNOWN")
            .append(" (").append(code).append(')');
        if (httpStatus > 0) line.append(" http ").append(httpStatus);
        StringBuilder causes = new StringBuilder();
        Throwable current = cause;
        for (int i = 0; current != null && i < MAX_CAUSES; i++) {
            if (causes.length() > 0) causes.append(" < ");
            causes.append(typeName(current.getClass()));
            current = current.getCause() == current ? null : current.getCause();
        }
        if (causes.length() > 0) line.append(" cause ").append(causes);
        return DiagnosticRedactor.redact(line.toString());
    }

    /** "media3 stalled 16 s" for a stall of at least {@link #STALL_MS}, else null. */
    static String stalled(long ms) {
        return ms < STALL_MS ? null : "media3 stalled " + ms / 1000 + " s";
    }

    /** "media3 reconnect 1/3 in 1000 ms" (LiveReconnect). */
    static String reconnect(int attempt, int of, long waitMs) {
        return "media3 reconnect " + attempt + "/" + of + " in " + waitMs + " ms";
    }

    /** "media3 reconnect ok after 2": the channel plays again. */
    static String reconnected(int attempts) {
        return "media3 reconnect ok after " + attempts;
    }

    /** "media3 gave up after 3": every attempt failed, the error shows. */
    static String gaveUp(int attempts) {
        return "media3 gave up after " + attempts;
    }

    private static String typeName(Class<?> type) {
        while (type.getSimpleName().isEmpty() && type.getSuperclass() != null) type = type.getSuperclass();
        return type.getSimpleName();
    }
}
