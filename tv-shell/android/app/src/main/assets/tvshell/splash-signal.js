/*
 * TV shell: tells Android when the page's start screen can be seen, so the
 * native «Cargando» screen can go before the app is ready.
 *
 * Sends ["splashShown"] when #initial-splash is in the page, the scene it
 * shows is decoded and both start screen fonts are loaded (a few times, see
 * send()). Android then
 * waits for the WebView to confirm a drawn frame (EarlySplash.java). Without
 * the bridge, or if anything fails, nothing is sent and «Cargando» stays until
 * the app is ready, as before.
 *
 * Also sends ["splashScene", "day" | "night"] so the native start screen of
 * the next start shows the chosen scene (StartScreenScene.java).
 *
 * Added by the shell next to tv.js (ShellSite, devserver/server.mjs), or at
 * document start on a hosted page. ES5 on purpose: the oldest WebView the
 * shell supports (Android 7.1) runs it. docs/architecture/workspace-shell.md
 */
(function () {
    'use strict';
    var bridge = window.TvShell;
    if (
        !bridge ||
        typeof bridge.postMessage !== 'function' ||
        window.__splashSignal
    )
        return;
    window.__splashSignal = true;

    function splash() {
        return document.getElementById('initial-splash');
    }

    /** The URL of the scene the start screen shows (night, day or the still one). */
    function sceneUrl(el) {
        var match = /url\(["']?([^"')]+)["']?\)/.exec(
            window.getComputedStyle(el).backgroundImage || ''
        );
        return match ? match[1] : null;
    }

    function sceneReady(url) {
        return new Promise(function (resolve, reject) {
            var img = new Image();
            if (typeof img.decode === 'function') {
                img.src = url;
                img.decode().then(resolve, reject);
                return;
            }
            img.onload = resolve;
            img.onerror = reject;
            img.src = url;
        });
    }

    function fontsReady() {
        var fonts = document.fonts;
        if (!fonts || typeof fonts.load !== 'function')
            return Promise.resolve();
        return Promise.all([
            fonts.load('16px "Press Start 2P"'),
            fonts.load('16px VT323'),
        ]);
    }

    /*
     * Android drops a signal that arrives before it shows the new document (it
     * may be the old page's), so it is repeated a few times while the start
     * screen is up; Android asks for one confirmation per load.
     */
    var SENDS = 5;
    var EVERY_MS = 200;

    function send(left) {
        if (!splash()) return; // the app is already up
        try {
            bridge.postMessage(JSON.stringify(['splashShown']));
        } catch (e) {
            return; // «Cargando» stays until the app is ready.
        }
        if (left > 1)
            setTimeout(function () {
                send(left - 1);
            }, EVERY_MS);
    }

    function start() {
        var el = splash();
        if (!el) return;
        var url = sceneUrl(el);
        if (!url) return;
        Promise.all([sceneReady(url), fontsReady()]).then(
            function () {
                send(SENDS);
            },
            function () {
                // A scene or font that fails: «Cargando» stays until the app is ready.
            }
        );
    }

    /*
     * Day or Night, for the native start screen of the next start: the saved
     * copy the page's head script reads (its key, in app-splash-scene.ts, ends
     * in ".splashScene"), so a change made in Settings counts; without it, what
     * the head script set on <html>. Night unless Day, as in the page.
     */
    function chosenScene() {
        try {
            var store = window.localStorage;
            for (var i = 0; i < store.length; i++) {
                var key = store.key(i);
                if (/\.splashScene$/.test(key))
                    return store.getItem(key) === 'day' ? 'day' : 'night';
            }
        } catch (e) {
            // No storage: what the page shows.
        }
        return document.documentElement.getAttribute('data-splash') === 'day'
            ? 'day'
            : 'night';
    }

    var reported = null;
    function reportScene() {
        var scene = chosenScene();
        if (scene === reported) return;
        try {
            bridge.postMessage(JSON.stringify(['splashScene', scene]));
            reported = scene;
        } catch (e) {
            // The next start shows the last scene Android heard.
        }
    }

    try {
        if (document.readyState === 'loading')
            document.addEventListener('DOMContentLoaded', start);
        else start();
    } catch (e) {
        // Never break the page.
    }
    try {
        // At once (the copy is read before the first frame), and when the app is
        // left: a choice changed in Settings is then saved for the next start.
        reportScene();
        document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'hidden') reportScene();
        });
        window.addEventListener('pagehide', reportScene);
    } catch (e) {
        // The next start shows the last scene Android heard.
    }
})();
