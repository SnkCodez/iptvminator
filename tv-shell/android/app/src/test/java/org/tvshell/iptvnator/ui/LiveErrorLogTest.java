package org.tvshell.iptvnator.ui;

import java.io.IOException;
import java.net.SocketTimeoutException;

public class LiveErrorLogTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("Live error log: " + what);
    }

    public static void main(String[] args) {
        String url = "http://example.test:8080/live/someone/secret/12345.ts";
        Throwable cause = new IOException("read failed on " + url + " (Sports Channel 1)",
            new SocketTimeoutException("timeout reading " + url));

        String line = LiveErrorLog.error("ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT", 2002, -1, cause);
        check(line.equals("media3 error ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT (2002)"
            + " cause IOException < SocketTimeoutException"), "the code's name and number, and the causes' types: " + line);
        check(!line.contains("example.test") && !line.contains("secret") && !line.contains("12345"),
            "never the stream address: " + line);
        check(!line.contains("Sports"), "never the channel name: " + line);

        String http = LiveErrorLog.error("ERROR_CODE_IO_BAD_HTTP_STATUS", 2004, 503, null);
        check(http.equals("media3 error ERROR_CODE_IO_BAD_HTTP_STATUS (2004) http 503"),
            "an HTTP status is only its number: " + http);

        String odd = LiveErrorLog.error("see " + url, 1000, -1, null);
        check(odd.equals("media3 error UNKNOWN (1000)"), "a code name that is not one is not logged: " + odd);
        check(LiveErrorLog.error(null, 1000, -1, null).equals("media3 error UNKNOWN (1000)"), "no code name");

        Throwable loop = new IOException("a");
        Throwable deep = loop;
        for (int i = 0; i < 10; i++) deep = new IllegalStateException("b", deep);
        String chain = LiveErrorLog.error("ERROR_CODE_IO_UNSPECIFIED", 2000, -1, deep);
        check(chain.split(" < ").length == 4, "at most four causes: " + chain);

        Throwable anonymous = new RuntimeException("c") {};
        check(LiveErrorLog.error("ERROR_CODE_UNSPECIFIED", 1000, -1, anonymous).endsWith(" cause RuntimeException"),
            "an anonymous cause logs the type it extends");

        check(LiveErrorLog.stalled(4999) == null, "a short stall is not logged");
        check("media3 stalled 16 s".equals(LiveErrorLog.stalled(16_400)), "a long stall, in whole seconds");

        check("media3 reconnect 1/3 in 1000 ms".equals(LiveErrorLog.reconnect(1, 3, 1000)), "an attempt");
        check("media3 reconnect ok after 2".equals(LiveErrorLog.reconnected(2)), "the channel came back");
        check("media3 gave up after 3".equals(LiveErrorLog.gaveUp(3)), "every attempt failed");
    }
}
