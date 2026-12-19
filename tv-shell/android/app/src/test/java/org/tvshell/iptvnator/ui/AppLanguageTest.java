package org.tvshell.iptvnator.ui;

import java.util.Locale;

public class AppLanguageTest {
    private static void check(boolean ok, String what) {
        if (!ok) throw new AssertionError("App language: " + what);
    }

    public static void main(String[] args) {
        check("es".equals(AppLanguage.tag("es")), "Spanish from the page");
        check("pt-BR".equals(AppLanguage.tag("pt-BR")), "a language with its region");
        check("zh-TW".equals(AppLanguage.tag(" zh-TW ")), "spaces around are dropped");
        check(AppLanguage.tag(null).isEmpty(), "none sent: the TV's own language");
        check(AppLanguage.tag("").isEmpty(), "empty: the TV's own language");
        check(AppLanguage.tag("es; rm -rf").isEmpty() && AppLanguage.tag("x").isEmpty()
            && AppLanguage.tag("english-language-tag-too-long").isEmpty(), "anything else is ignored");

        check(AppLanguage.locale("es", Locale.US).getLanguage().equals("es"), "the app's language wins");
        check(AppLanguage.locale("pt-BR", Locale.US).getCountry().equals("BR"), "with its region");
        check(AppLanguage.locale("", Locale.US) == Locale.US, "no language: the system's");
        check(AppLanguage.locale("bogus tag", Locale.FRANCE) == Locale.FRANCE, "a bad one: the system's");
        System.out.println("App language checks passed");
    }
}
