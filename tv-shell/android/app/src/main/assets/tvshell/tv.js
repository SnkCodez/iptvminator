/*
 * IPTVnator TV shell — remote-control layer.
 *
 * Loaded by the shell's local server before the Angular bundle (same-origin
 * script, so the app's CSP `script-src 'self'` allows it). It does not touch
 * IPTVnator's code: it only listens to key events and drives focus.
 *
 *   D-pad            → spatial navigation between the app's focusable elements
 *                      (Android's FocusFinder algorithm), with "scroll and look
 *                      again" for virtual-scroll lists.
 *   Center / Enter   → activation (native for buttons/links, synthesized click
 *                      for elements this layer made focusable, fullscreen on a
 *                      focused <video> — external player when it cannot play the
 *                      format (or video.js is in error) —,
 *                      soft keyboard on text fields).
 *   Back             → window.__tvShell.back(): closes overlays (Escape), leaves
 *                      fullscreen, goes back in history, finally asks the shell
 *                      to exit.
 *   Menu             → window.__tvShell.menu(): context menu on the focused item.
 *   Media keys       → window.__tvShell.media('playpause' | 'rewind' | ...).
 *
 * Android exposes `window.TvShell.postMessage` on the local origin. Without it
 * (plain browser) a console stub is used and F9/F10/F8/F7 emulate Back/Menu/
 * Play-Pause/External player.
 */
(function () {
    'use strict';

    if (window.__tvShell) {
        return;
    }

    var DIR = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    var FOCUS_CLASS = 'tv-focus';
    var MADE_FOCUSABLE = 'data-tv-focusable';
    var MEDIA_URL_RE = /\.(m3u8|m3u|ts|mp4|mkv|avi|mov|webm|mpd|aac|mp3|flac)(\?|#|$)|\/(live|movie|movies|series|play|stream|hls|dash|radio)\//i;

    var touchLayout = window.__tvShellTouchLayout === true ||
        (document.currentScript && document.currentScript.getAttribute('data-layout') === 'touch');
    var bridge = window.TvShell || null;
    var isAndroid = !!bridge && typeof bridge.postMessage === 'function';
    var api = { handheld: isAndroid && !!touchLayout };
    var lastRect = null; // where focus last was, for recycled/removed elements
    var lastMediaUrl = null;
    // MediaSource playback sessions (see installMediaSourceTracking): the first
    // request of a session is the stream, later ones never replace it.
    var session = null;     // { pinned, seen } while an MSE engine is attached
    var prevSession = null; // { pin, seen } of the session before it
    var lastMediaTitle = null;
    var currentVideo = null;
    var foreground = true;
    var navDepth = 0;
    var exitArmedUntil = 0;
    var lastArrowAt = 0;
    var heldArrow = null; // arrow pressed and not released yet: only its keydowns can be queued repeats
    var movePainted = true; // the last D-pad move has reached the screen (a held key waits for it)
    var keepScreenOn = false;

    // --------------------------------------------------------------- bridge
    function native(method) {
        var args = Array.prototype.slice.call(arguments, 1);
        if (isAndroid) {
            try {
                bridge.postMessage(JSON.stringify([method].concat(args)));
            } catch (e) {
                log('bridge.' + method + ' failed');
            }
        } else {
            log('bridge.' + method + '()');
        }
        return undefined;
    }

    function log(message) {
        if (window.__tvShellDebug || !isAndroid) {
            try {
                console.log('[tvshell] ' + message);
            } catch (e) {
                /* ignore */
            }
        }
    }

    // ---------------------------------------------------------------- style
    function installStyle() {
        var style = document.createElement('style');
        style.setAttribute('data-tvshell', '');
        style.textContent =
            '.' + FOCUS_CLASS + '{outline:3px solid var(--app-focus-ring,#7cc4ff)!important;outline-offset:2px!important;' +
            'scroll-margin:32px;box-shadow:0 0 0 3px rgba(0,0,0,.55)!important;border-radius:6px}' +
            'video.' + FOCUS_CLASS + '{outline-offset:-3px!important}' +
            // In fullscreen the picture fills the screen, so a ring on it (or on the fullscreen
            // root itself) is a frame around the TV, not a focus cue. Controls inside keep theirs.
            '.' + FOCUS_CLASS + ':fullscreen,:fullscreen video.' + FOCUS_CLASS + ',' +
            '.' + FOCUS_CLASS + ':-webkit-full-screen,:-webkit-full-screen video.' + FOCUS_CLASS +
            '{outline:none!important;box-shadow:none!important}' +
            'body.tv-shell *{cursor:none!important}' +
            // Fullscreen playback (TV layout): option B, the loading ring, the message, the timeline note.
            '.tv-shell-fill{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;' +
            'max-width:none!important;max-height:none!important;margin:0!important;border-radius:0!important;' +
            'z-index:2147483000!important;background:#000!important}' +
            '.tv-shell-playback{position:absolute;inset:0;z-index:2147483600;display:flex;align-items:center;' +
            'justify-content:center;pointer-events:none}' +
            '.tv-shell-playback[data-mode="none"]{display:none}' +
            '.tv-shell-playback[data-mode="loading"]{background:#000}' +
            // The message sits at the top: the player's own error panel below (retry, another player,
            // diagnostics) stays visible and reachable.
            '.tv-shell-playback[data-mode="error"]{align-items:flex-start;padding-top:7vh}' +
            '.tv-shell-playback[data-mode="error"] .tv-shell-playback__message{background:var(--app-tv-message-bg,rgba(0,0,0,.82));' +
            'padding:18px 28px;border-radius:12px}' +
            '.tv-shell-playback__ring{width:72px;height:72px;border-radius:50%;border:6px solid var(--app-tv-ring-track,rgba(255,255,255,.22));' +
            'border-top-color:var(--app-tv-overlay-fg,#fff);animation:tv-shell-spin 1s linear infinite}' +
            '.tv-shell-playback[data-mode="stalled"] .tv-shell-playback__ring{background:var(--app-tv-ring-bg,rgba(0,0,0,.55));' +
            'box-shadow:0 0 0 16px var(--app-tv-ring-bg,rgba(0,0,0,.55))}' +
            '@keyframes tv-shell-spin{to{transform:rotate(360deg)}}' +
            '.tv-shell-playback__message{color:var(--app-tv-overlay-fg,#fff);text-align:center;font:500 30px/1.35 system-ui,sans-serif;max-width:70%}' +
            '.tv-shell-playback__message small{display:block;margin-top:14px;font-size:22px;opacity:.8}' +
            '.tv-shell-timeline-note{position:absolute;left:50%;bottom:132px;transform:translateX(-50%);z-index:2147483601;' +
            'padding:10px 18px;border-radius:10px;background:var(--app-tv-overlay-bg,rgba(0,0,0,.78));color:var(--app-tv-overlay-fg,#fff);' +
            'font:500 22px/1.3 system-ui,sans-serif;pointer-events:none;white-space:nowrap;text-align:center}' +
            '.tv-shell-timeline-note strong{display:block;font-size:30px}' +
            // Up/Down on a live channel: a card across the bottom, 20 px from the edges, in the
            // theme's colours only (the page always declares them; paintChannelStrip draws its
            // parts): the logo or the initials in a circle, the number and the name, the programme
            // with what is left, and its progress.
            '.tv-shell-channel-strip{position:absolute;left:20px;right:20px;bottom:20px;z-index:2147483601;' +
            'display:flex;align-items:center;box-sizing:border-box;padding:16px 24px;border-radius:16px;' +
            // Each color-mix line has one without it first: a WebView before Chrome 111 drops it.
            'background:var(--app-widget-header-bg);' +
            'background:color-mix(in srgb,var(--app-widget-header-bg) 94%,transparent);' +
            'border:1px solid transparent;' +
            'border:1px solid color-mix(in srgb,var(--app-on-surface) 18%,transparent);' +
            'color:var(--app-on-surface);font:500 30px/1.3 system-ui,sans-serif;pointer-events:none;overflow:hidden}' +
            // margin, not flex gap (Chrome 84).
            '.tv-shell-channel-strip__logo{flex:none;width:72px;height:72px;margin-right:20px;border-radius:50%;overflow:hidden;display:flex;' +
            'align-items:center;justify-content:center;background:var(--app-selection-color);' +
            'color:var(--app-selection-on-color);font:700 28px/1 system-ui,sans-serif}' +
            '.tv-shell-channel-strip__logo img{width:100%;height:100%;object-fit:contain}' +
            '.tv-shell-channel-strip__text{flex:1;min-width:0}' +
            '.tv-shell-channel-strip__title,.tv-shell-channel-strip__programme{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
            '.tv-shell-channel-strip__number{color:var(--app-accent-text);font-weight:700;margin-right:14px}' +
            '.tv-shell-channel-strip__programme{font-size:22px;color:var(--app-body-color)}' +
            '.tv-shell-channel-strip__rail{height:6px;margin-top:10px;border-radius:3px;overflow:hidden;background:var(--app-progress-rail)}' +
            '.tv-shell-channel-strip__bar{height:100%;background:var(--app-progress-color)}' +
            'body.tv-shell ::-webkit-scrollbar{width:0;height:0}' +
            (fullMotion() ? '' : LITE_MOTION_CSS);
        (document.head || document.documentElement).appendChild(style);
    }

    /** Motion a Stick pays for on every frame and a remote never needs (see the performance audit). */
    var LITE_MOTION_CSS =
        // A card, a category entry or a rail link animates its box-shadow for 180-200 ms when the
        // ring lands on it or leaves it: a style and paint pass per frame for two elements after
        // every press, on a device with no hover to need it.
        'body.tv-shell mat-card,body.tv-shell .nav-item,body.tv-shell .portal-rail-link{transition:none!important}' +
        // The LIVE dot's endless pulse restyles the page on every frame while a channel plays.
        'body.tv-shell .player-controls__live-dot{animation:none!important}' +
        // The "select a channel" placeholder bobs its icon forever: 60 compositor frames a second on
        // an idle list, and extra style work on every D-pad step while it shows.
        'body.tv-shell .empty-state-icon{animation:none!important}' +
        // Dashboard hero: the slideshow still advances every 8 s (the active dot's fill animation ends
        // and the app moves on), but as a cut: no 700 ms crossfade, no 8 s zoom of a full-width image,
        // no entrance animation, and the dot fills in one step. An idle home screen then draws about
        // one frame a second instead of sixty.
        // (Scoped to its host: the detail page's hero uses the same class names.)
        'html.tv-shell lib-dashboard-hero .hero__dot-fill::before{animation-timing-function:steps(1,end)!important}' +
        'html.tv-shell lib-dashboard-hero .hero__content{animation:none!important}' +
        'html.tv-shell lib-dashboard-hero .hero__backdrop,html.tv-shell lib-dashboard-hero .hero__backdrop-image{transition:none!important}';

    /** Kill switch for the motion rules: localStorage['tvshell.fullMotion'] = '1', then reload.
     *  Added in October 2026; remove it two releases later if nobody needs it. */
    function fullMotion() {
        try {
            return window.localStorage.getItem('tvshell.fullMotion') === '1';
        } catch (e) {
            return false;
        }
    }

    // ------------------------------------------------------------- geometry
    function rectOf(el) {
        var r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    }

    // Room past the viewport edges a candidate may sit in. move() opens it in the direction of
    // travel: a virtual list keeps a few rows rendered past the fold and the next one is among them.
    var reach = { top: 0, right: 0, bottom: 0, left: 0 };

    function inView(r) {
        if (r.width < 2 || r.height < 2) return false;
        return !(r.bottom < -reach.top || r.right < -reach.left ||
            r.top > window.innerHeight + reach.bottom || r.left > window.innerWidth + reach.right);
    }

    function isVisible(el) {
        if (!el.isConnected) return false;
        // The geometry first: it rejects most of a long list before the ancestor walk and the style.
        return inView(el.getBoundingClientRect()) && isShown(el);
    }

    // Transparent native inputs retain activation while their component draws the control.
    function controlSurface(el) {
        if (el.tagName !== 'INPUT') return null;
        if (el.type === 'range' && el.classList.contains('player-controls__slider--timeline')) {
            return el.closest('.player-controls__timeline-bar');
        }
        if (!/^(checkbox|radio)$/.test(el.type)) return null;
        return el.closest('mat-checkbox,mat-radio-button');
    }

    /** The ancestor walk and the computed style: asked only of the few elements that matter. */
    function isShown(el) {
        if (el.closest('[hidden],[inert],[aria-hidden="true"],.cdk-visually-hidden,.cdk-overlay-backdrop')) return false;
        var cs = getComputedStyle(el);
        if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none') return false;
        if (cs.opacity !== '0') return true;
        var surface = controlSurface(el);
        return !!surface && isShown(surface);
    }

    function isDisabled(el) {
        return el.disabled === true || el.getAttribute('aria-disabled') === 'true' || el.classList.contains('mat-mdc-button-disabled');
    }

    var CANDIDATE_SELECTOR = [
        'a[href]', 'button', 'input', 'select', 'textarea', 'summary', 'video', 'audio[controls]', 'iframe',
        '[tabindex]', '[contenteditable="true"]',
        '[role="button"]', '[role="link"]', '[role="option"]', '[role="menuitem"]', '[role="menuitemcheckbox"]',
        '[role="menuitemradio"]', '[role="tab"]', '[role="checkbox"]', '[role="radio"]', '[role="switch"]',
        '[role="treeitem"]', '[role="gridcell"]', '[role="slider"]', '[role="combobox"]',
        '.mat-mdc-list-item', '.mat-mdc-card', '.mat-mdc-chip', 'mat-chip', 'mat-card', '[mat-ripple]', '[matripple]', '.mat-mdc-tab'
    ].join(',');

    var INTERACTIVE_ROLE = /^(button|link|option|menuitem|menuitemcheckbox|menuitemradio|tab|checkbox|radio|switch|treeitem|gridcell|slider|combobox|textbox|searchbox|spinbutton)$/;

    var NATIVE_FOCUSABLE = /^(a|button|input|select|textarea|summary|iframe)$/i;

    function isNativelyFocusable(el) {
        if (NATIVE_FOCUSABLE.test(el.tagName)) return !(el.tagName === 'A' && !el.hasAttribute('href'));
        if (el.hasAttribute('contenteditable')) return true;
        var tabindex = el.getAttribute('tabindex');
        return tabindex !== null && Number(tabindex) >= 0;
    }

    /** Elements with an interactive role but no tabindex are made focusable. */
    function ensureFocusable(el) {
        if (isNativelyFocusable(el)) return true;
        var role = el.getAttribute('role');
        var clickable = INTERACTIVE_ROLE.test(role || '') || el.tagName === 'VIDEO' || /mat-mdc-list-item|mat-mdc-card|mat-mdc-chip|mat-mdc-tab/.test(el.className || '') ||
            /^(mat-chip|mat-card)$/i.test(el.tagName) || el.hasAttribute('mat-ripple') || el.hasAttribute('matripple');
        var tabindex = el.getAttribute('tabindex');
        if (tabindex !== null) {
            // Negative tabindex is a landing zone unless the element is an action.
            return clickable || el.hasAttribute(MADE_FOCUSABLE);
        }
        if (!clickable) return false;
        el.setAttribute('tabindex', '-1');
        el.setAttribute(MADE_FOCUSABLE, '');
        return true;
    }

    /** Overlay content that is not a place to navigate in: toasts and tooltips. */
    var TOAST_SELECTOR = '.mat-mdc-snack-bar-container,mat-snack-bar-container,[role="status"],[role="alert"],[role="tooltip"]';

    /** Topmost applicable overlay, else the fullscreen owner or the document. */
    function navigationScope() {
        // A player filling the screen with CSS (fullscreen refused) is a fullscreen for navigation.
        var filled = playSession && playSession.filled && playSession.surface.isConnected ? playSession.surface : null;
        var base = document.fullscreenElement || filled || document;
        var active = document.activeElement;
        if (active && active !== document.body) {
            var pane = active.closest('.cdk-overlay-pane');
            // A snack bar's action button must not lock the D-pad into the toast while it shows.
            if (pane && base.contains(pane) && !pane.querySelector(TOAST_SELECTOR)) return pane;
        }
        var backdrop = base.querySelector('.cdk-overlay-backdrop.cdk-overlay-backdrop-showing');
        if (backdrop) {
            var panes = base.querySelectorAll('.cdk-overlay-pane');
            for (var i = panes.length - 1; i >= 0; i--) {
                if (panes[i].querySelector('[role="dialog"],mat-dialog-container,mat-bottom-sheet-container,[role="menu"],[role="listbox"]')) return panes[i];
            }
            if (panes.length) return panes[panes.length - 1];
        }
        return base;
    }

    /** The checks that cost: the disabled state, the ancestor walk, the style, the container test. */
    function qualifies(el) {
        // A row's scroll arrows (tabindex -1) are for the pointer: the D-pad scrolls a row by
        // moving along it, and stopping on an arrow between two cards would be a dead step.
        if (el.classList && el.classList.contains('rail__chev')) return false;
        // Details chips (an age rating, a duration) only open an explanation on hover: on the TV
        // they are not stops between the title and the Play row.
        if (!touchLayout && el.classList && el.classList.contains('meta-chip__facet')) return false;
        if (isDisabled(el) || !isShown(el) || !ensureFocusable(el)) return false;
        // Landing zones (dialog container, scroll owners, detail shells)
        // are never navigation targets: their children are.
        return !isContainerFocus(el);
    }

    /** `lazy`: geometry only; the caller asks qualifies() of the element it picks. */
    function candidates(scope, exclude, lazy) {
        var nodes = scope.querySelectorAll(CANDIDATE_SELECTOR);
        var out = [];
        for (var i = 0; i < nodes.length; i++) {
            var el = nodes[i];
            if (el === exclude || !el.isConnected) continue;
            if (el.tagName === 'INPUT' && el.type === 'hidden') continue;
            var r = el.getBoundingClientRect();
            if (!inView(r)) continue;
            if (!lazy && !qualifies(el)) continue;
            out.push({ el: el, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } });
        }
        return out;
    }

    // Android FocusFinder (frameworks/base/core/java/android/view/FocusFinder.java)
    function isCandidate(src, dest, dir) {
        var cx = (src.left + src.right) / 2;
        var cy = (src.top + src.bottom) / 2;
        switch (dir) {
            case 'left': return (src.right > dest.right || src.left >= dest.right) && src.left > dest.left && dest.right <= cx;
            case 'right': return (src.left < dest.left || src.right <= dest.left) && src.right < dest.right && dest.left >= cx;
            case 'up': return (src.bottom > dest.bottom || src.top >= dest.bottom) && src.top > dest.top && dest.bottom <= cy;
            case 'down': return (src.top < dest.top || src.bottom <= dest.top) && src.bottom < dest.bottom && dest.top >= cy;
        }
        return false;
    }

    function beamsOverlap(dir, a, b) {
        if (dir === 'left' || dir === 'right') return b.bottom > a.top && b.top < a.bottom;
        return b.right > a.left && b.left < a.right;
    }

    function isToDirectionOf(dir, src, dest) {
        switch (dir) {
            case 'left': return src.left >= dest.right;
            case 'right': return src.right <= dest.left;
            case 'up': return src.top >= dest.bottom;
            case 'down': return src.bottom <= dest.top;
        }
        return false;
    }

    function majorAxisDistance(dir, src, dest) {
        var d;
        switch (dir) {
            case 'left': d = src.left - dest.right; break;
            case 'right': d = dest.left - src.right; break;
            case 'up': d = src.top - dest.bottom; break;
            default: d = dest.top - src.bottom;
        }
        return Math.max(0, d);
    }

    function majorAxisDistanceToFarEdge(dir, src, dest) {
        var d;
        switch (dir) {
            case 'left': d = src.left - dest.left; break;
            case 'right': d = dest.right - src.right; break;
            case 'up': d = src.top - dest.top; break;
            default: d = dest.bottom - src.bottom;
        }
        return Math.max(1, d);
    }

    function minorAxisDistance(dir, src, dest) {
        if (dir === 'left' || dir === 'right') return Math.abs((src.top + src.bottom) / 2 - (dest.top + dest.bottom) / 2);
        return Math.abs((src.left + src.right) / 2 - (dest.left + dest.right) / 2);
    }

    function weightedDistance(major, minor) {
        return 13 * major * major + minor * minor;
    }

    function beamBeats(dir, src, r1, r2) {
        var r1InBeam = beamsOverlap(dir, src, r1);
        var r2InBeam = beamsOverlap(dir, src, r2);
        if (r2InBeam || !r1InBeam) return false;
        if (!isToDirectionOf(dir, src, r2)) return true;
        if (dir === 'left' || dir === 'right') return true;
        return majorAxisDistance(dir, src, r1) < majorAxisDistanceToFarEdge(dir, src, r2);
    }

    function isBetterCandidate(dir, src, r1, r2) {
        if (!isCandidate(src, r1, dir)) return false;
        if (!isCandidate(src, r2, dir)) return true;
        if (beamBeats(dir, src, r1, r2)) return true;
        if (beamBeats(dir, src, r2, r1)) return false;
        return weightedDistance(majorAxisDistance(dir, src, r1), minorAxisDistance(dir, src, r1)) <
            weightedDistance(majorAxisDistance(dir, src, r2), minorAxisDistance(dir, src, r2));
    }

    /** `allow`: optional filter, e.g. the workspace zones a move may reach. */
    function findNext(dir, srcRect, scope, exclude, allow) {
        var list = candidates(scope, exclude, true);
        var best = null;
        for (var i = 0; i < list.length; i++) {
            var c = list[i];
            if (allow && !allow(c.el)) continue;
            if (exclude && (exclude.contains(c.el) || c.el.contains(exclude))) {
                // nested: a card and the button inside it. Allow leaving a child
                // for its parent only when the parent is in the direction.
                if (!isCandidate(srcRect, c.rect, dir)) continue;
            }
            // The geometry first; the costly checks only for an element that would take the
            // lead. A hidden or disabled element, or a container, never takes it: the ranking is
            // the one the qualified elements alone would give (the comparator is not transitive).
            if (best === null) {
                if (isCandidate(srcRect, c.rect, dir) && qualifies(c.el)) best = c;
            } else if (isBetterCandidate(dir, srcRect, c.rect, best.rect) && qualifies(c.el)) {
                best = c;
            }
        }
        return best;
    }

    // ------------------------------------------------------------ scrolling
    function scrollableAncestor(el, dir) {
        var node = el && el !== document ? el.parentElement : null;
        var vertical = dir === 'up' || dir === 'down';
        while (node && node !== document.body && node !== document.documentElement) {
            var cs = getComputedStyle(node);
            var overflow = vertical ? cs.overflowY : cs.overflowX;
            if (/(auto|scroll|overlay)/.test(overflow)) {
                var canScroll = vertical ? node.scrollHeight > node.clientHeight + 1 : node.scrollWidth > node.clientWidth + 1;
                if (canScroll) return node;
            }
            node = node.parentElement;
        }
        return document.scrollingElement || document.documentElement;
    }

    /** How far `scroller` can still scroll towards `dir`. */
    function scrollRoom(scroller, dir) {
        switch (dir) {
            case 'up': return scroller.scrollTop;
            case 'left': return scroller.scrollLeft;
            case 'down': return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
            default: return scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft;
        }
    }

    /**
     * The nearest ancestor of `el` (the page included) that can still scroll towards `dir`, or null
     * when every one is at its edge in that direction.
     */
    function scrolledAncestor(el, dir) {
        var vertical = dir === 'up' || dir === 'down';
        for (var node = el && el.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
            var cs = getComputedStyle(node);
            if (!/(auto|scroll|overlay)/.test(vertical ? cs.overflowY : cs.overflowX)) continue;
            if (scrollRoom(node, dir) > 1) return node;
        }
        var page = document.scrollingElement || document.documentElement;
        return scrollRoom(page, dir) > 1 ? page : null;
    }

    /** The box of the vertically scrolling list holding `el` (not the page), or null. */
    function listRegion(el) {
        for (var node = el && el.parentElement; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
            if (/(auto|scroll|overlay)/.test(getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight + 1) {
                return node.getBoundingClientRect();
            }
        }
        return null;
    }

    /**
     * Is `el` an entry of a list running along `dir`: a row of cards for Left/Right, a column of
     * entries for Up/Down? Its peers share its tag and first class and line up with it. In
     * Settings, a radio group whose choices wrap into rows is one option, not a column: rows that
     * start at the same left edge only line up by chance (the theme cards, the System theme's
     * light/dark choices). Elsewhere (the player's settings panel, in a column or in wrapped rows
     * when the player is small) the end of a group stays the end of the list.
     */
    function isListItem(el, dir) {
        var token = el && el.classList && el.classList[0];
        if (!token || !window.CSS || !CSS.escape) return false;
        if ((dir === 'up' || dir === 'down') && inWrappedChoices(el)) return false;
        var sel = el.tagName.toLowerCase() + '.' + CSS.escape(token);
        var r = el.getBoundingClientRect();
        var vertical = dir === 'up' || dir === 'down';
        var box = el.parentElement;
        for (var depth = 0; box && box !== document.body && depth < 4; depth++, box = box.parentElement) {
            var peers = box.querySelectorAll(sel);
            if (peers.length < 2) continue;
            for (var i = 0; i < peers.length; i++) {
                if (peers[i] === el) continue;
                var p = peers[i].getBoundingClientRect();
                if (p.width > 0 && Math.abs(vertical ? p.left - r.left : p.top - r.top) < 2) return true;
            }
            return false;
        }
        return false;
    }

    /** A filter for the options of the Settings page in `options` (null outside Settings). */
    function inSettingsOptions(options, allow) {
        return options ? function (el) { return options.contains(el) && allow(el); } : null;
    }

    /** Is `el` a choice of a Settings radio group laid out in rows (not a single column)? */
    function inWrappedChoices(el) {
        return inRows(el.closest('.settings-content [role="radiogroup"]'));
    }

    /**
     * Do two choices of `group` sit side by side? Asked of the whole group, so a choice left alone
     * on the last row of a wrapped group still counts as one of its rows.
     */
    function inRows(group) {
        return !!group && Array.prototype.some.call(group.querySelectorAll('[role="radio"]'), function (a, i, all) {
            return a.getBoundingClientRect().width > 0 && Array.prototype.some.call(all, function (b, j) {
                return j > i && b.getBoundingClientRect().width > 0 &&
                    Math.abs(b.getBoundingClientRect().top - a.getBoundingClientRect().top) < 2;
            });
        });
    }

    function scrollInDirection(scroller, dir, item) {
        var before = dir === 'up' || dir === 'down' ? scroller.scrollTop : scroller.scrollLeft;
        var vertical = dir === 'up' || dir === 'down';
        // From an item of a virtual list: one item's worth, so the rows it renders next are the
        // neighbours (a page at a time lands the focus far from where it was). Else 60% of a page,
        // which is how a page that ends in text is read.
        var box = item ? item.getBoundingClientRect() : null;
        var size = box ? (vertical ? box.height : box.width) : 0;
        var amount = size >= 24 ? size : vertical ? Math.max(80, scroller.clientHeight * 0.6) : Math.max(80, scroller.clientWidth * 0.6);
        var delta = dir === 'up' || dir === 'left' ? -amount : amount;
        // Never animated: the next decision reads the rects right away, and a rail with
        // `scroll-behavior: smooth` would still be moving.
        try {
            scroller.scrollTo({ top: vertical ? before + delta : scroller.scrollTop, left: vertical ? scroller.scrollLeft : before + delta, behavior: 'instant' });
        } catch (e) {
            if (vertical) scroller.scrollTop = before + delta;
            else scroller.scrollLeft = before + delta;
        }
        var after = vertical ? scroller.scrollTop : scroller.scrollLeft;
        return after !== before;
    }

    // ---------------------------------------------------------------- focus
    function paintFocus(el) {
        el.classList.add(FOCUS_CLASS);
        var surface = controlSurface(el);
        if (surface && el.type === 'range') surface = surface.querySelector('.player-controls__timeline-track') || surface;
        if (surface) surface.classList.add(FOCUS_CLASS);
    }

    // A text field reached with the D-pad must not raise the soft keyboard: the WebView shows it
    // for any focus that follows a key press, and the next arrow then lands on the keyboard
    // instead of the next control. The field is held read-only while it only has the remote's
    // focus; OK makes it editable again and opens the keyboard (see onKeyDown). Read-only rather
    // than inputmode="none": the WebView handles OK on an editable field itself, so the page
    // would never see the key that should open the keyboard.
    var TEXT_INPUT_TYPE = /^(text|search|url|email|password|tel|number)$/;
    var KEYBOARD_HELD = 'data-tv-keyboard-held';

    function isTextField(el) {
        if (el.tagName === 'TEXTAREA') return true;
        return el.tagName === 'INPUT' && TEXT_INPUT_TYPE.test((el.getAttribute('type') || 'text').toLowerCase());
    }

    function holdKeyboard(el) {
        if (!isAndroid || !isTextField(el) || el.readOnly || el.hasAttribute(KEYBOARD_HELD)) return;
        el.setAttribute(KEYBOARD_HELD, '');
        el.readOnly = true;
        el.addEventListener('blur', releaseKeyboard, { once: true });
    }

    function releaseKeyboard(elOrEvent) {
        var el = elOrEvent && elOrEvent.target ? elOrEvent.target : elOrEvent;
        if (!el || !el.hasAttribute || !el.hasAttribute(KEYBOARD_HELD)) return false;
        el.removeAttribute(KEYBOARD_HELD);
        el.readOnly = false;
        return true;
    }

    function isHardwareEdit(event) {
        var key = event.key;
        if (key === 'Backspace' || key === 'Delete' || (key === 'Insert' && event.shiftKey)) return true;
        if (key && key.length === 1 && event.getModifierState('AltGraph')) return true;
        if ((event.ctrlKey || event.metaKey) && !event.altKey) return /^[vxyz]$/i.test(key);
        return key && key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey;
    }

    // ------------------------------------------------------------ search box (TV)
    // OK / Search on the keyboard while typing in a search box: the box and the keyboard close and
    // the focus goes to the first result; Back from the results returns to the box, text kept.
    var searchReturn = null; // { input, path }

    function isSearchField(el) {
        if (!el || el.tagName !== 'INPUT' || !isTextField(el)) return false;
        if ((el.getAttribute('type') || '').toLowerCase() === 'search') return true;
        var hints = [el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('name'),
            el.getAttribute('formcontrolname'), String(el.className)].join(' ');
        return /search|buscar|busca|recherch|suche|cerca|pesquis|zoek|szuk|поиск/i.test(hints) ||
            !!el.closest('[role="search"]');
    }

    var RESULT_SELECTOR = 'mat-card, a[href], [role="option"], [role="row"], [role="gridcell"], mat-list-item, .mat-mdc-list-item';

    /**
     * The first result of a search, in page order: the first item showing the searched text, else
     * the first card or list row, else the first control. Never the box's own buttons, a filter
     * (checkbox, switch) or anything outside the content (the box may sit in the top bar).
     */
    function firstResultAfter(input) {
        var box = input.closest('mat-form-field, [role="search"], form') || input.parentElement;
        var rail = document.querySelector(RAIL_SELECTOR);
        var header = document.querySelector(HEADER_SELECTOR);
        var query = String(input.value || '').trim().toLowerCase();
        var list = candidates(document, input);
        var found = { text: null, item: null, any: null };
        function earlier(slot, el) {
            if (!found[slot] || (found[slot].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING)) found[slot] = el;
        }
        for (var i = 0; i < list.length; i++) {
            var el = list[i].el;
            if (box && box.contains(el)) continue;
            if (el.tagName === 'INPUT' || el.closest('mat-checkbox, mat-slide-toggle, mat-button-toggle-group')) continue;
            if (zoneOf(el, rail, header) !== 'content') continue;
            earlier('any', el);
            if (el.matches(RESULT_SELECTOR)) earlier('item', el);
            var label = (el.getAttribute('aria-label') || el.innerText || '').toLowerCase();
            if (query && label.indexOf(query) !== -1) earlier('text', el);
        }
        return found.text || found.item || found.any;
    }

    function finishSearch(input) {
        searchReturn = { input: input, path: location.pathname };
        settle(function () {
            if (!input.isConnected) return true;
            var first = firstResultAfter(input);
            if (!first) return false;
            setFocus(first);
            return true;
        });
    }

    /** Back from the results of a search box: the box again, with its text. */
    function backToSearch() {
        var back = searchReturn;
        if (!back || touchLayout || document.fullscreenElement) return false;
        searchReturn = null;
        if (!back.input.isConnected || location.pathname !== back.path ||
                document.activeElement === back.input || !isShown(back.input)) return false;
        setFocus(back.input);
        return true;
    }

    /** OK on a text field: make a held field editable again, then open the keyboard. */
    function openKeyboard(el) {
        releaseKeyboard(el);
        // The next task: the field must be editable (and still focused) when the shell asks.
        setTimeout(function () {
            if (document.activeElement === el) native('showKeyboard');
        }, 0);
    }

    function setFocus(el, opts) {
        var previous = document.querySelectorAll('.' + FOCUS_CLASS);
        for (var i = 0; i < previous.length; i++) previous[i].classList.remove(FOCUS_CLASS);
        holdKeyboard(el);
        try {
            el.focus({ preventScroll: true });
        } catch (e) {
            el.focus();
        }
        paintFocus(el);
        try {
            el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' }); // never animated
        } catch (e) {
            try {
                el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            } catch (e2) {
                /* ignore */
            }
        }
        lastRect = rectOf(el);
        movePainted = false;
        requestAnimationFrame(function () {
            // This frame draws the move and fires the scroll event; the list renders the rows it
            // uncovered in the change-detection pass scheduled from it (a timer, queued before this one).
            setTimeout(function () {
                movePainted = true;
            }, 0);
        });
        if (!(opts && opts.silent)) revealPlayerControls(el);
    }

    function sourceRect() {
        var active = document.activeElement;
        if (active && active !== document.body && isVisible(active)) return rectOf(active);
        if (lastRect) return lastRect;
        return { left: -1, top: -1, right: 0, bottom: 0, width: 1, height: 1 };
    }


    /** A focus landing zone (dialog container, scroll owner, detail page) rather than an action. */
    function isContainerFocus(el) {
        if (!el || el === document.body) return false;
        if (NATIVE_FOCUSABLE.test(el.tagName) || el.tagName === 'VIDEO' || el.tagName === 'AUDIO') return false;
        var role = el.getAttribute('role');
        if (role && INTERACTIVE_ROLE.test(role)) return false;
        if (el.hasAttribute(MADE_FOCUSABLE)) return false;
        var inner = el.querySelector(CANDIDATE_SELECTOR);
        return !!inner;
    }

    function enterContainer(container) {
        var list = candidates(container, container);
        if (!list.length) return false;
        var origin = lastRect && !(lastRect.left === container.getBoundingClientRect().left && lastRect.top === container.getBoundingClientRect().top)
            ? lastRect : { left: -1e4, top: -1e4, right: -1e4, bottom: -1e4 };
        var best = null, bestScore = Infinity;
        for (var i = 0; i < list.length; i++) {
            var r = list[i].rect;
            var score = r.top * 3 + r.left; // reading order, top-left first
            if (origin.left > -1e4) {
                var dx = (r.left + r.right) / 2 - (origin.left + origin.right) / 2;
                var dy = (r.top + r.bottom) / 2 - (origin.top + origin.bottom) / 2;
                score = dx * dx + dy * dy;
            }
            if (score < bestScore) {
                bestScore = score;
                best = list[i];
            }
        }
        setFocus(best.el);
        return true;
    }

    /**
     * The entry to land on when entering the list that holds `el` from outside it: the selected
     * one, else the first. A list is the nearest ancestor (not holding `from`) with several
     * elements of `el`'s tag and first class; anything else keeps `el`.
     */
    function listEntry(el, from) {
        var token = el.classList && el.classList[0];
        if (!token || !window.CSS || !CSS.escape) return el;
        var sel = el.tagName.toLowerCase() + '.' + CSS.escape(token);
        for (var box = el.parentElement; box && box !== document.body; box = box.parentElement) {
            if (box.contains(from)) return el;
            var items = box.querySelectorAll(sel);
            if (items.length < 2) continue;
            // Only a stacked list: a toolbar (a player header's Back, Favorite, ... row) keeps the
            // nearest button, or Right would jump to its first one.
            var a = items[0].getBoundingClientRect(), b = items[1].getBoundingClientRect();
            if (b.top < a.bottom - 1) return el;
            var chosen = box.querySelector(sel + '.selected,' + sel + '.active,' + sel + '[aria-selected="true"],' +
                sel + '[aria-current]:not([aria-current="false"])');
            // The mark can sit on the entry's row instead (channel rows mark .active on the wrapper).
            for (var i = 0; !chosen && i < items.length; i++) {
                var mark = items[i].closest('.selected,.active,[aria-selected="true"]');
                if (mark && box.contains(mark) && mark !== box) chosen = items[i];
            }
            chosen = chosen || items[0];
            return chosen.isConnected && qualifies(chosen) ? chosen : el;
        }
        return el;
    }

    // ------------------------------------------------------------- category lists
    // A list of categories beside its items: Xtream and Stalker categories, an M3U playlist's
    // groups, the Favorites folders. Right from it lands on the list's first item (top-left),
    // never the one level with the category on screen; back in the same category, on the item
    // focused last there. Left out of the list returns to the chosen category.
    var CATEGORY_ENTRY = 'button.nav-item.category-item,button.nav-item.group-nav-item,button.folder-row';
    var CATEGORY_CHOSEN = 'button.category-item--selected,button.group-nav-item.selected,button.folder-row[aria-pressed="true"]';
    var CATEGORY_ITEM = 'button.channel-content,mat-card';
    var categoryMemory = null; // { path, category, label, el }: the item focused last, and its category

    function plainText(el) {
        return (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
    }

    /** The chosen category on screen, or null (no category list here). */
    function chosenCategory() {
        var chosen = document.querySelector(CATEGORY_CHOSEN);
        return chosen && isVisible(chosen) && qualifies(chosen) ? chosen : null;
    }

    /** Is `el` one of the items beside a category list? */
    function isCategoryItem(el) {
        return !!(el && el.matches && el.matches(CATEGORY_ITEM) && !el.closest('.cdk-overlay-container') &&
            document.querySelector(CATEGORY_ENTRY));
    }

    /** Remembers the item focused (focusin), with the category it belongs to. */
    function noteCategoryItem(el) {
        if (!isCategoryItem(el)) return;
        var chosen = chosenCategory();
        categoryMemory = chosen ? { path: location.pathname, category: plainText(chosen), label: plainText(el), el: el } : null;
    }

    /** Where Right from the category list lands, or null to keep the usual move. */
    function categoryListEntry() {
        var chosen = chosenCategory();
        if (!chosen) return null;
        var kept = categoryMemory;
        if (kept && kept.path === location.pathname && kept.category === plainText(chosen)) {
            // A virtual list may have drawn the row again: the same label is the same item.
            if (kept.el.isConnected && plainText(kept.el) === kept.label && qualifies(kept.el)) return kept.el;
            var again = document.querySelectorAll(CATEGORY_ITEM);
            for (var i = 0; i < again.length; i++) {
                if (isCategoryItem(again[i]) && plainText(again[i]) === kept.label && qualifies(again[i])) return again[i];
            }
        }
        var best = null, bestRect = null;
        var items = document.querySelectorAll(CATEGORY_ITEM);
        for (var j = 0; j < items.length; j++) {
            var el = items[j];
            if (!isCategoryItem(el) || !isVisible(el) || !qualifies(el)) continue;
            var r = el.getBoundingClientRect();
            if (!best || r.top < bestRect.top - 4 || (Math.abs(r.top - bestRect.top) <= 4 && r.left < bestRect.left)) {
                best = el;
                bestRect = r;
            }
        }
        return best;
    }

    // ------------------------------------------------------------- zones
    // The workspace splits the screen into the left rail, the top bar and the content. Spatial
    // navigation alone crossed between them: a rail icon far below (Settings) lost to a nearer
    // card, and Right from the rail landed in the top bar. With the TV layout:
    //   rail     Up/Down step icon by icon in order and stop at the ends; Right enters the content
    //   content  Left may reach the rail (on the current section's icon), Up may reach the top bar;
    //            Down and Right stay in the content; in Settings, only Left reaches the section
    //            list from a section's options
    //   top bar  Down returns to the content, Left may reach the rail, Up and Right stay in it
    // Overlays and fullscreen keep their own scope and are not affected.
    var RAIL_SELECTOR = '.app-rail';
    var HEADER_SELECTOR = 'app-workspace-shell-header';
    var lastContentFocus = null; // { el, path }: where Right from the rail returns to on this page

    /**
     * From a Settings section's options only Left reaches the list of sections beside them: Down
     * at the last option stays there instead of falling back to the nearest entry ("About").
     */
    function fencedFromSections(from, el, dir) {
        return dir !== 'left' && !!el.closest('app-workspace-settings-context-panel') &&
            !from.closest('app-workspace-settings-context-panel');
    }

    function zoneOf(el, rail, header) {
        if (!el || el === document.body) return null;
        if (rail && rail.contains(el)) return 'rail';
        if (header && header.contains(el)) return 'header';
        if (el.closest && el.closest('.cdk-overlay-container')) return 'overlay';
        return 'content';
    }

    /** The zones of the workspace, or null where they do not apply. */
    function workspaceZones(scope) {
        if (touchLayout || scope !== document || document.fullscreenElement) return null;
        var rail = document.querySelector(RAIL_SELECTOR);
        if (!rail || !isVisible(rail)) return null;
        return { rail: rail, header: document.querySelector(HEADER_SELECTOR) };
    }

    /** May a move in `dir` from the `from` zone land on an element of the `to` zone? */
    function zoneAllows(from, to, dir) {
        if (to === from) return true;
        if (to === 'rail') return dir === 'left';
        if (from === 'content') return to === 'header' && dir === 'up';
        if (from === 'header') return to === 'content' && dir === 'down';
        return false;
    }

    function railItems(rail) {
        return candidates(rail, null).sort(function (a, b) { return a.rect.top - b.rect.top; });
    }

    /** The rail icon of the section on screen, if it is marked. */
    function currentRailItem(rail) {
        var mark = rail.querySelector('[aria-current="page"],.is-active,.active');
        return mark && mark.isConnected && qualifies(mark) ? mark : null;
    }

    /** Where Right from the rail lands: the content element focused last on this page, else the top-left one. */
    function contentEntry(zones, from) {
        var kept = lastContentFocus && lastContentFocus.path === location.pathname ? lastContentFocus.el : null;
        if (kept && kept.isConnected && inView(kept.getBoundingClientRect()) && qualifies(kept)) return kept;
        var list = candidates(document, null);
        var best = null, bestScore = Infinity;
        for (var i = 0; i < list.length; i++) {
            // Snack bars and tooltips live in the overlay container, outside the content zone.
            if (zoneOf(list[i].el, zones.rail, zones.header) !== 'content') continue;
            var score = list[i].rect.top * 3 + list[i].rect.left; // reading order, top-left first
            if (score < bestScore) {
                bestScore = score;
                best = list[i].el;
            }
        }
        return best ? listEntry(best, from) : null;
    }

    function moveInRail(dir, active, zones) {
        if (dir === 'left') return false;
        if (dir === 'right') {
            var entry = contentEntry(zones, active);
            if (!entry) return false;
            setFocus(entry);
            return true;
        }
        var items = railItems(zones.rail);
        for (var i = 0; i < items.length; i++) {
            if (items[i].el !== active) continue;
            var next = items[i + (dir === 'down' ? 1 : -1)];
            if (!next) return false; // the ends stay
            setFocus(next.el);
            return true;
        }
        return false;
    }

    function move(dir, retried) {
        var scope = navigationScope();
        var active = document.activeElement;
        if (!retried && isContainerFocus(active) && enterContainer(active)) return true;
        var exclude = active && active !== document.body ? active : null;
        var zones = exclude ? workspaceZones(scope) : null;
        var zone = zones ? zoneOf(exclude, zones.rail, zones.header) : null;
        if (zone === 'rail') return moveInRail(dir, exclude, zones);
        var allow = zone === 'content' || zone === 'header' ? function (el) {
            if (zone === 'content' && fencedFromSections(exclude, el, dir)) return false;
            return zoneAllows(zone, zoneOf(el, zones.rail, zones.header), dir);
        } : null;
        // In the content a move first follows its own row or column (candidates in its beam): what
        // is further along, scrolled away or not drawn yet by a virtual list, comes before anything
        // else, so no row, category or item is skipped. With nothing left along it, Up and Left
        // leave the content (top bar, rail); Down and Right stop at the end of a row or a list.
        var media = exclude && (exclude.tagName === 'VIDEO' || exclude.tagName === 'AUDIO');
        var guided = zone === 'content' && !media;
        var leaving = guided && (dir === 'up' || dir === 'left');
        var src = sourceRect();
        if (exclude && (exclude.tagName === 'VIDEO' || exclude.tagName === 'AUDIO')) {
            // The picture is huge and its controls sit inside it: navigate
            // from its centre so overlay buttons count as "above"/"below".
            var cx = (src.left + src.right) / 2, cy = (src.top + src.bottom) / 2;
            src = { left: cx - 1, top: cy - 1, right: cx + 1, bottom: cy + 1, width: 2, height: 2 };
        }
        // A row already rendered past the fold is the next stop: scrollIntoView brings it in
        // by one row, instead of a page scroll and a second look 60 ms later.
        reach[dir === 'up' ? 'top' : dir === 'down' ? 'bottom' : dir] = dir === 'up' || dir === 'down' ? window.innerHeight : window.innerWidth;
        var next;
        try {
            var along = guided ? function (el) {
                return zoneOf(el, zones.rail, zones.header) === 'content' && !fencedFromSections(exclude, el, dir) &&
                    beamsOverlap(dir, src, el.getBoundingClientRect());
            } : null;
            // In Settings, Up takes the nearest option above among the section's options (Android's
            // own ranking), not the first one in its column: options sit in rows of different widths,
            // and the column skipped the rows beside it (the accent colours, the System theme's pair).
            // With none above within reach (the screen and one screen above it) it scrolls and looks
            // again, as before, so the top is reached one row at a time instead of jumping to
            // whatever shows there.
            next = findNext(dir, src, scope, exclude, guided && dir === 'up'
                ? inSettingsOptions(exclude.closest('.settings-content'), allow) || along
                : along || allow);
            var scrollAlong = guided && !next ? scrolledAncestor(exclude, dir) : null;
            if (guided && !next && !scrollAlong && (leaving || !isListItem(exclude, dir))) {
                // Sideways out of a list's entry (a channel row's heart): only to something level
                // with that list, never a toolbar above or below it (the list's own tabs).
                var region = dir === 'left' || dir === 'right' ? listRegion(exclude) : null;
                next = findNext(dir, src, scope, exclude, region ? function (el) {
                    if (!allow(el)) return false;
                    if (zoneOf(el, zones.rail, zones.header) !== 'content') return true;
                    var r = el.getBoundingClientRect();
                    return r.bottom > region.top && r.top < region.bottom;
                } : allow);
            }
        } finally {
            reach.top = reach.right = reach.bottom = reach.left = 0;
        }
        // A sideways step into another list (rail to categories, categories to channels) lands on
        // that list's selected entry, else its first, instead of whichever entry is level with the
        // source: the Live TV rail icon sits beside the 4th category.
        var intoItems = dir === 'right' && exclude && exclude.matches && exclude.matches(CATEGORY_ENTRY) ? categoryListEntry() : null;
        var backToCategory = !intoItems && dir === 'left' && isCategoryItem(exclude) && (!next || !isCategoryItem(next.el))
            ? chosenCategory() : null;
        if (intoItems || backToCategory) next = { el: intoItems || backToCategory };
        else if (next && exclude && (dir === 'left' || dir === 'right')) next = { el: listEntry(next.el, exclude) };
        // Left into the rail returns to the icon of the section on screen.
        if (next && zones && zoneOf(next.el, zones.rail, zones.header) === 'rail') {
            next = { el: currentRailItem(zones.rail) || next.el };
        }
        // Channel list beside a preview player: keep the row's own actions reachable. When
        // Right leaves the row, prefer the picture over unrelated controls beside the list.
        // Left from that picture returns to the playing channel, not an overlay button in its
        // left half (the picture's centre is the source, so those count as "left" of it).
        if (dir === 'left' && exclude && exclude.tagName === 'VIDEO' && !document.fullscreenElement) {
            var playing = document.querySelector('.channel-list-item.active .channel-content');
            if (playing && qualifies(playing) && (scope === document || scope.contains(playing)) &&
                playing.getBoundingClientRect().right <= exclude.getBoundingClientRect().left + 1) {
                next = { el: playing };
            }
        }
        var row = dir === 'right' && exclude && exclude.closest && exclude.closest('.channel-list-item');
        if (row && (!next || !row.contains(next.el))) {
            var preview = activeVideo();
            if (preview && preview.isConnected && (scope === document || scope.contains(preview))) {
                var pr = preview.getBoundingClientRect();
                if (pr.width > 0 && pr.left >= row.getBoundingClientRect().right - 1 && qualifies(preview)) next = { el: preview };
            }
        }
        // The picture covers the whole player, so it never counts as "above" the controls dock and
        // Up would skip it for an overlay button in a corner. Leaving the dock upwards returns to
        // the picture instead (Down from the picture enters the dock, Up from it reaches the overlay).
        if (dir === 'up' && exclude && exclude.closest) {
            var dock = exclude.closest('.player-controls__bar');
            if (dock && (!next || !dock.contains(next.el))) {
                var shell = dock.closest('[class*="player-shell"]');
                var picture = shell && shell.querySelector('video');
                if (picture && picture.isConnected && (scope === document || scope.contains(picture)) && qualifies(picture)) next = { el: picture };
            }
        }
        if (next) {
            setFocus(next.el);
            return true;
        }
        if (scrollAlong) {
            // Scroll along and look again; repeated until the list reaches its edge, so a row or a
            // category (also one a virtual list has not drawn yet) is never skipped. One item at a
            // time from a list item, so the next row is drawn before the next look.
            if (scrollInDirection(scrollAlong, dir, exclude)) {
                movePainted = false;
                setTimeout(function () {
                    if (!move(dir, true)) movePainted = true;
                }, 60);
                return true;
            }
            return false;
        }
        if (guided) return false; // every scroller is at its edge in this direction: stay
        if (!retried) {
            var scroller = scrollableAncestor(exclude || (scope === document ? document.body : scope), dir);
            var virtualList = exclude && /^cdk-virtual-scroll-viewport$/i.test(scroller && scroller.tagName);
            if (scroller && scrollInDirection(scroller, dir, virtualList ? exclude : null)) {
                // Virtual scroll renders rows asynchronously: look again shortly. A held key
                // waits for that second look as it waits for a drawn move.
                movePainted = false;
                setTimeout(function () {
                    if (!move(dir, true)) movePainted = true;
                }, 60);
                return true;
            }
        }
        return false;
    }

    function focusFirst(scope, exclude) {
        scope = scope || navigationScope();
        var list = candidates(scope, exclude || null);
        if (!list.length) return false;
        // Prefer whatever is closest to where focus last was, else top-left.
        var origin = lastRect || { left: 0, top: 0, right: 0, bottom: 0 };
        var best = null, bestScore = Infinity;
        for (var i = 0; i < list.length; i++) {
            var r = list[i].rect;
            var dx = (r.left + r.right) / 2 - (origin.left + origin.right) / 2;
            var dy = (r.top + r.bottom) / 2 - (origin.top + origin.bottom) / 2;
            var score = dx * dx + dy * dy + 1;
            // Content beats chrome: rows, cards and links over icon buttons,
            // the main area over toolbars and rails.
            var el = list[i].el;
            if (/mat-mdc-icon-button/.test(el.className || '')) score *= 3;
            if (scope === document && !el.closest('main,[role="main"],.cdk-overlay-pane')) score *= 2;
            if (el.closest(TOAST_SELECTOR)) score *= 4;
            if (score < bestScore) {
                bestScore = score;
                best = list[i];
            }
        }
        setFocus(best.el, { silent: true });
        return true;
    }

    // -------------------------------------------------- app widget handling
    // The browser still needs the key while the caret can move that way; once it
    // cannot, the D-pad leaves the field (the Android EditText behaviour).
    function caretCanMove(el, dir) {
        var start = el.selectionStart, end = el.selectionEnd;
        if (typeof start !== 'number' || typeof end !== 'number') return el.value.length > 0; // email/number: null in Chrome
        if (start !== end) return true;
        if (dir === 'left' || dir === 'up') return start > 0;
        return end < el.value.length;
    }

    function passThroughArrow(el, dir) {
        if (!el || el === document.body) return false;
        var horizontal = dir === 'left' || dir === 'right';
        var tag = el.tagName;
        // On the video: Left/Right stay with the app (seek); Up/Down navigate
        // to the player controls and the rest of the page (the TV remote owns
        // the volume anyway).
        // A live picture has nothing to seek: Left goes back to the list beside it (see move),
        // Right stays with the player and shows its controls.
        if (tag === 'VIDEO' || tag === 'AUDIO') return horizontal && (dir === 'right' || canSeek(el) || !!document.fullscreenElement);
        // Expanded comboboxes keep Up/Down for their active descendant; horizontal
        // arrows follow the input caret rule so the remote can reach other controls.
        var role = el.getAttribute('role');
        if (role === 'combobox' && el.getAttribute('aria-expanded') === 'true' && !horizontal) return true;
        if (tag === 'INPUT') {
            var type = (el.getAttribute('type') || 'text').toLowerCase();
            if (type === 'range') return horizontal;
            if (/^(text|search|url|email|password|tel|number)$/.test(type)) return horizontal && caretCanMove(el, dir);
            if (type === 'radio') return horizontal; // Up/Down can leave the group on a remote without Tab.
            return false;
        }
        if (tag === 'TEXTAREA') return caretCanMove(el, dir);
        if (el.isContentEditable) return true; // no value/selection to inspect
        if (role === 'slider') return horizontal;
        if (el.closest('[role="menu"],[role="menubar"],[role="listbox"],mat-option,.mat-mdc-autocomplete-panel')) return !horizontal || !!el.closest('[role="menubar"]');
        if (el.closest('.mat-mdc-slider,mat-slider')) return horizontal;
        if (el.closest('[data-tv-passthrough]')) return true;
        return false;
    }

    function canSeek(media) {
        // A shared timeline reflects the engine's seek capability, even for raw-TS VOD whose
        // video element duration is Infinity. It remains rendered during temporary buffering.
        var player = media.closest('[class*="player-shell"]');
        if (player && player.querySelector('.player-controls__slider--timeline')) return true;
        var d = media.duration;
        if (isFinite(d) && d > 0) return true;
        // Legacy Video.js keeps the corrected raw-TS duration on the player.
        var root = media.closest('.video-js');
        var engine = root && root.player;
        d = engine && typeof engine.duration === 'function' ? engine.duration() : NaN;
        return typeof d === 'number' && isFinite(d) && d > 0;
    }

    function revealPlayerControls(el) {
        var player = el.closest && el.closest('[class*="player"],[class*="controls"],video,.vjs-tech');
        if (!player) return;
        var target = player.tagName === 'VIDEO' ? player.parentElement || player : player;
        try {
            // The shared controls surface (libs/ui/playback player-controls) reveals on
            // pointermove only; a synthetic MouseEvent never reaches those listeners.
            // pointerType 'mouse': the surface ignores 'touch'.
            if (window.PointerEvent) {
                target.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', isPrimary: true, clientX: 10, clientY: 10 }));
            }
            target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 10, clientY: 10 })); // legacy video.js chrome
        } catch (e) {
            /* ignore */
        }
    }

    /** Tells the shell whether the screen must stay on (something plays in the document). */
    function syncKeepScreenOn(startedPlaying) {
        var playing = startedPlaying === true || anyMediaPlaying();
        if (playing === keepScreenOn) return;
        keepScreenOn = playing;
        native('setKeepScreenOn', playing);
    }

    function anyMediaPlaying() {
        var media = document.querySelectorAll('video,audio');
        for (var i = 0; i < media.length; i++) {
            if (!media[i].paused && !media[i].ended) return true;
        }
        return false;
    }

    function activeVideo() {
        // The element of a player page the user left keeps its source: playing it would be
        // ghost audio with no interface to stop it.
        if (currentVideo && !currentVideo.isConnected) currentVideo = null;
        var videos = document.querySelectorAll('video,audio');
        var best = null, bestArea = -1;
        for (var i = 0; i < videos.length; i++) {
            var v = videos[i];
            if (!v.isConnected) continue;
            var r = v.getBoundingClientRect();
            var area = r.width * r.height;
            if (!v.paused && v.readyState > 0) area += 1e9; // playing wins
            if (area > bestArea) {
                bestArea = area;
                best = v;
            }
        }
        return best || currentVideo;
    }

    // ------------------------------------------------------------ key input
    function onKeyDown(event) {
        // A key the user pressed ends any wait for a page to place the focus (open and return).
        if (event.isTrusted) lastUserKeyAt = performance.now();
        if (event.defaultPrevented && !event.__tvshell) return;
        var dir = DIR[event.key];
        var active = document.activeElement;
        // Release before the browser performs the hardware keyboard's default editing action.
        if (active && active.hasAttribute(KEYBOARD_HELD) && isHardwareEdit(event)) {
            releaseKeyboard(active);
        }
        // OK / Search on the keyboard while typing a search: the app searches as usual (the key
        // is not taken), then the box and the keyboard close and the first result gets the focus.
        if (!touchLayout && event.key === 'Enter' && active && !active.hasAttribute(KEYBOARD_HELD) &&
                !active.readOnly && isSearchField(active)) {
            var searchBox = active;
            setTimeout(function () { finishSearch(searchBox); }, 0);
        }
        if (!touchLayout && !event.ctrlKey && !event.altKey && !event.metaKey) {
            // Timeline: OK jumps to the chosen point; Up or Down gives the choice up.
            if (scrub && event.key === 'Enter') {
                event.preventDefault();
                event.stopImmediatePropagation();
                endScrub(true);
                return;
            }
            if (scrub && (dir === 'up' || dir === 'down')) endScrub(false);
            // A live channel in fullscreen: Up is the next channel and Down the previous one.
            if ((dir === 'up' || dir === 'down') && canStepChannel(active, playSession, dir)) {
                event.preventDefault();
                event.stopImmediatePropagation();
                // A held key is one press: each channel is a new connection to the provider. (The
                // keys the shell forwards carry no `repeat`.)
                if (!event.repeat && heldArrow !== event.key) stepChannel(playSession, dir);
                else channelLog(dir + ' held: ignored');
                heldArrow = event.key;
                return;
            }
            if ((dir === 'up' || dir === 'down') && playSession && playSession.kind === 'live' &&
                    inPlaybackScreen(playSession)) {
                channelLog(dir + ': no channel change (controls open)');
            }
            if ((dir === 'left' || dir === 'right') && isTimeline(active)) {
                event.preventDefault();
                event.stopImmediatePropagation();
                // A held key keeps moving a chosen point, but is one tap before that.
                if (!event.repeat || scrub) timelineKey(active, dir);
                return;
            }
            // Fullscreen playback: OK or any arrow on the picture shows the controls on play/pause.
            // The controls hid by themselves (4 s after the last key) with the focus still on one
            // of them: the first key only shows them again, it does not press that control.
            if (playSession && (dir || event.key === 'Enter') && inPlaybackScreen(playSession) &&
                    (onPicture(active, playSession) || controlsHidden(playSession))) {
                event.preventDefault();
                event.stopImmediatePropagation();
                showPlayerControls(playSession);
                return;
            }
        }
        if (dir) {
            if (event.ctrlKey || event.altKey || event.metaKey) return;
            // A held key repeats every 50 ms, faster than a step through a long list: the
            // repeats that waited in the queue would keep moving focus after the key is released.
            var now = performance.now();
            if (heldArrow === event.key && now - lastArrowAt < 250 && now - event.timeStamp > 120) {
                event.preventDefault();
                event.stopImmediatePropagation();
                return;
            }
            if (heldArrow === event.key && !movePainted) {
                // A repeat before the previous move is drawn: input outranks rendering, so the
                // focus would run through the list unseen and jump on release. The key is
                // still down: the next repeat moves again, once this frame is out.
                event.preventDefault();
                event.stopImmediatePropagation();
                return;
            }
            heldArrow = event.key;
            lastArrowAt = now;
            if (passThroughArrow(active, dir)) {
                revealPlayerControls(active);
                return;
            }
            event.preventDefault();
            event.stopImmediatePropagation();
            if (active && (active.tagName === 'VIDEO' || active.tagName === 'AUDIO')) {
                revealPlayerControls(active);
                var player = active.closest('[class*="player-shell"]');
                var dock = dir === 'down' && player && player.querySelector('.player-controls__bar');
                if (dock && navigationScope().contains(dock)) {
                    // Let the shared dock render before spatial navigation can leave the player.
                    requestAnimationFrame(function () {
                        if (document.activeElement === active && !focusFirst(dock)) move(dir);
                    });
                    return;
                }
                if (!move(dir)) {
                    setTimeout(function () {
                        // Only if nothing moved meanwhile: a held key's later repeats are paced.
                        if (document.activeElement === active) move(dir);
                    }, 120);
                }
                return;
            }
            if (!move(dir)) {
                revealPlayerControls(active || document.body);
            }
            return;
        }
        if (event.key === 'Enter') {
            if (event.repeat !== true) noteActivation(active);
            if (!active || active === document.body) {
                if (focusFirst()) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }
                return;
            }
            if (active.tagName === 'VIDEO' || active.tagName === 'AUDIO') {
                event.preventDefault();
                event.stopImmediatePropagation();
                if (isUnplayable(active)) {
                    var recovery = active.closest('[data-tv-inline-recovery]');
                    if (!recovery) api.openExternal();
                    else {
                        var primary = recovery.querySelector('[data-tv-recovery-primary]');
                        if (primary) setFocus(primary);
                    }
                } else toggleFullscreen(active);
                return;
            }
            if (active.tagName === 'TEXTAREA') {
                // The first OK on a textarea reached with the D-pad opens the keyboard instead of
                // typing a new line; after that Enter behaves natively.
                if (active.hasAttribute(KEYBOARD_HELD)) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                    openKeyboard(active);
                }
                return;
            }
            if (isTextField(active)) {
                if (active.hasAttribute(KEYBOARD_HELD)) {
                    // First OK on a field reached with the D-pad: open the keyboard, don't submit.
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }
                openKeyboard(active);
                return; // otherwise let the app submit on Enter if it wants to
            }
            // Android's DPAD_CENTER maps to Enter. Native checkboxes/radios only activate
            // with Space in a browser, so handle OK explicitly and prevent form submission.
            if ((active.tagName === 'INPUT' && /^(checkbox|radio)$/.test(active.type)) || active.hasAttribute(MADE_FOCUSABLE)) {
                event.preventDefault();
                event.stopImmediatePropagation();
                active.click();
            }
            return;
        }
        if (!isAndroid) {
            // Browser emulation of the remote's special keys.
            if (event.key === 'F9') { event.preventDefault(); api.back(); }
            else if (event.key === 'F10') { event.preventDefault(); api.menu(); }
            else if (event.key === 'F8') { event.preventDefault(); api.media('playpause'); }
            else if (event.key === 'F7') { event.preventDefault(); api.openExternal(); }
        }
    }

    /** A format the engine cannot play (decode / not supported), unlike a dropped connection. */
    function isUnplayable(media) {
        return (media.error && media.error.code >= 3) || hasPlayerError(media);
    }

    function hasPlayerError(media) {
        var root = media.closest && media.closest('.video-js');
        if (root && root.player && typeof root.player.error === 'function') {
            try {
                return !!root.player.error();
            } catch (e) {
                return false;
            }
        }
        return false;
    }

    /** Select on the picture: go fullscreen (Back leaves it again). */
    function toggleFullscreen(media) {
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(function () { /* ignore */ });
            return;
        }
        // The app owns fullscreen: its F shortcut (player-controls ControlsShortcuts) puts
        // the right surface in fullscreen for every player, dock, title and channel panel
        // included, and calls preventDefault when it handled the key. Still inside the
        // trusted Enter keydown, so requestFullscreen keeps its user activation.
        var shortcut = new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', keyCode: 70, which: 70, bubbles: true, cancelable: true });
        shortcut.__tvshell = true;
        media.dispatchEvent(shortcut);
        if (shortcut.defaultPrevented) {
            setTimeout(function () { setFocus(media, { silent: true }); }, 300);
            return;
        }
        // Fallback (no shortcut owner attached): the player shell first, then vendor roots.
        var root = media.closest('[class*="player-shell"],.video-js,.art-video-player,[class*="player-container"],[class*="player__"]') || media.parentElement || media;
        var request = root.requestFullscreen || root.webkitRequestFullscreen;
        if (request) {
            try {
                var p = request.call(root);
                if (p && p.catch) p.catch(function () { /* ignore */ });
            } catch (e) {
                /* ignore */
            }
            setTimeout(function () { setFocus(media, { silent: true }); }, 300);
        } else {
            toggleMedia(media);
        }
    }

    function toggleMedia(media) {
        if (!media) return;
        if (media.paused) {
            var p = media.play();
            if (p && p.catch) p.catch(function () { /* ignore */ });
        } else {
            media.pause();
        }
    }

    // --------------------------------------------------------- public API
    api.move = function (dir) {
        return move(dir);
    };

    api.focusFirst = function () {
        return focusFirst();
    };

    /** Back button. Returns true when consumed by the page. */
    api.back = function () {
        var active = document.activeElement;
        // Open overlay (dialog, menu, select panel, bottom sheet, popover): Escape closes it.
        var pane = document.querySelector('.cdk-overlay-pane [role="dialog"],.cdk-overlay-pane [role="menu"],.cdk-overlay-pane [role="listbox"],.cdk-overlay-pane mat-bottom-sheet-container,.cdk-overlay-pane .mat-mdc-autocomplete-panel');
        if (pane) {
            var target = active && pane.contains(active) ? active : pane;
            var ev = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true });
            ev.__tvshell = true;
            target.dispatchEvent(ev);
            document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true }));
            setTimeout(function () {
                if (!touchLayout && (!document.activeElement || document.activeElement === document.body)) focusFirst();
            }, 120);
            return true;
        }
        var details = active && active.closest('[data-tv-inline-recovery] app-playback-diagnostic-panel details[open]');
        if (details) {
            details.open = false;
            setFocus(details.querySelector('summary'));
            return true;
        }
        // A panel of the player (the gear's settings): Back closes it, and it does not count as
        // the first Back of the double Back below.
        var panelClose = !touchLayout && playerPanelClose();
        if (panelClose) {
            panelClose.click();
            return true;
        }
        // A timeline jump being chosen: Back cancels it without moving.
        if (scrub) {
            endScrub(false);
            return true;
        }
        // A channel, movie or episode started with OK: the first Back only shows the controls and
        // "press Back again to exit"; a second one within 3 s stops or closes it and returns to
        // its entry. The error screen ("Press Back to return") leaves with one.
        if (!touchLayout && playSession && inPlaybackScreen(playSession) && playSession.mode !== 'error' &&
                performance.now() >= exitPlaybackUntil) {
            armPlaybackExit(playSession);
            return true;
        }
        exitPlaybackUntil = 0;
        if (!touchLayout && backFromPlayback()) {
            hideTimelineNote();
            return true;
        }
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(function () { /* ignore */ });
            return true;
        }
        // A movie or an episode playing inside its details page: close it and return to its entry.
        if (!touchLayout && closeInlinePlayer()) return true;
        // Back from a search's results: the search box again, with what was typed.
        if (backToSearch()) return true;
        // Focus parked on the video: leave "player mode" first. The video is
        // itself a candidate, so it is excluded here; with nothing else to land
        // on (a bare player page) Back falls through to the page-level Back.
        if (active && (active.tagName === 'VIDEO' || active.tagName === 'AUDIO')) {
            active.blur();
            lastRect = rectOf(active);
            if (!touchLayout && focusFirst(null, active)) return true;
        }
        // The app's own page-level Back lives in the workspace header. Match it by its
        // stable hooks (component class and the test id upstream relies on), not by the
        // aria-label, which is translated and overridden on detail pages.
        var headerBack = document.querySelector('[data-tv-back],.header-back,[data-test-id="workspace-header-back"]');
        if (headerBack && isVisible(headerBack) && !isDisabled(headerBack)) {
            headerBack.click();
            scheduleRefocus();
            return true;
        }
        if (canGoBackInApp()) {
            history.back(); // popstate decrements the fallback counter
            scheduleRefocus();
            return true;
        }
        var now = Date.now();
        if (now < exitArmedUntil) {
            native('exitApp');
            return true;
        }
        exitArmedUntil = now + 2500;
        native('showExitHint');
        return false;
    };

    /** Menu button: open the context menu of the focused element. */
    api.menu = function () {
        var active = document.activeElement;
        if (!active || active === document.body) {
            if (!focusFirst()) return false;
            active = document.activeElement;
        }
        if (active.tagName === 'VIDEO' || active.tagName === 'AUDIO') {
            var player = active.closest('[data-tv-inline-recovery]');
            var menu = player && player.querySelector('[data-tv-player-menu]');
            if (menu && isVisible(menu)) {
                setFocus(menu);
                menu.click();
                return true;
            }
            return api.openExternal();
        }
        var keyboard = new KeyboardEvent('keydown', { key: 'ContextMenu', code: 'ContextMenu', bubbles: true, cancelable: true });
        if (active.dispatchEvent(keyboard)) {
            var r = active.getBoundingClientRect();
            var ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 2 });
            active.dispatchEvent(ev);
        }
        setTimeout(function () {
            var pane = document.querySelector('.cdk-overlay-pane [role="menu"]');
            if (pane) {
                var first = pane.querySelector('[role="menuitem"]:not([disabled])');
                if (first) setFocus(first, { silent: true });
            }
        }, 150);
        return true;
    };

    api.setForeground = function (on) {
        foreground = !!on;
        if (foreground) return;
        document.querySelectorAll('video,audio').forEach(function (media) { media.pause(); });
        // Unload cross-origin trailers immediately, before the dialog's closing animation.
        document.querySelectorAll('app-trailer-dialog iframe').forEach(function (frame) { frame.removeAttribute('src'); });
        document.querySelectorAll('app-trailer-dialog [data-test-id="trailer-dialog-close"]').forEach(function (button) { button.click(); });
    };

    /** Media keys from the remote. */
    api.media = function (action) {
        var media = activeVideo();
        if (!media || !media.isConnected) return false;
        switch (action) {
            case 'playpause': toggleMedia(media); break;
            case 'play': toggleMedia(media.paused ? media : null); break;
            case 'pause': if (!media.paused) media.pause(); break;
            case 'stop': media.pause(); try { media.currentTime = 0; } catch (e) { /* live */ } break;
            case 'rewind': try { media.currentTime = Math.max(0, media.currentTime - 15); } catch (e) { /* live */ } break;
            case 'fastforward': try { media.currentTime = media.currentTime + 30; } catch (e) { /* live */ } break;
            default: return false;
        }
        revealPlayerControls(media);
        return true;
    };

    var KEY_CODES = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13 };

    function stepForwardedRange(slider, key) {
        var before = slider.value;
        var increase = (key === 'ArrowRight') !== (getComputedStyle(slider).direction === 'rtl');
        if (slider.step.toLowerCase() === 'any') {
            // Chromium uses 1% of the range for an arrow press on step="any".
            var min = Number(slider.min || '0');
            var max = Number(slider.max || '100');
            var span = (isFinite(max) ? max : 100) - (isFinite(min) ? min : 0);
            slider.valueAsNumber += (increase ? 1 : -1) * Math.max(0, span) / 100;
        } else if (increase) {
            slider.stepUp();
        } else {
            slider.stepDown();
        }
        if (slider.value !== before) {
            slider.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
            slider.dispatchEvent(new Event('change', { bubbles: true }));
        }
    }

    /**
     * D-pad and OK forwarded by the shell while a video is fullscreen: Chromium's fullscreen view
     * holds native focus then, so the keys never reach the page on their own. Replayed on the
     * focused element so the same handlers (this layer's, then the app's shortcuts) see them.
     */
    api.key = function (type, key) {
        var code = KEY_CODES[key];
        if (!code || (type !== 'keydown' && type !== 'keyup')) return false;
        var active = document.activeElement;
        var target = active && active !== document.body ? active : document;
        var fullscreen = document.fullscreenElement;
        var dir = DIR[key];
        if (type === 'keyup' && dir) heldArrow = null;
        // The fullscreen Android view can deliver trusted input to frames and text editors.
        if ((fullscreen && fullscreen.tagName === 'IFRAME') || target.tagName === 'IFRAME' ||
            (dir && isTextField(target) && (type === 'keyup' || passThroughArrow(target, dir)))) return false;
        var ev = new KeyboardEvent(type, { key: key, code: key, bubbles: true, cancelable: true });
        // The constructor ignores keyCode/which; players that still read them need the values.
        try {
            Object.defineProperty(ev, 'keyCode', { get: function () { return code; } });
            Object.defineProperty(ev, 'which', { get: function () { return code; } });
        } catch (e) {
            /* ignore */
        }
        var notHandled = target.dispatchEvent(ev);
        if (type !== 'keydown' || !notHandled || target === document) return true;
        // Synthetic keys do not perform the browser's native click or range action.
        if (key === 'Enter' &&
            (/^(BUTTON|A|SUMMARY)$/.test(target.tagName) || target.getAttribute('role') === 'button')) {
            target.click();
        } else if ((key === 'ArrowLeft' || key === 'ArrowRight') && target === document.activeElement &&
            target.matches('input[type="range"]:enabled') && !isDisabled(target)) {
            stepForwardedRange(target, key);
        }
        return true;
    };

    api.openDeviceSettings = function () {
        if (!api.handheld) return false;
        native('openSettings');
        return true;
    };

    api.openSettingsSection = function (section) {
        if (!api.handheld || (section !== 'server' && section !== 'playback' && section !== 'device')) return false;
        native('openSettings', section);
        return true;
    };

    var libraryConnection = isAndroid && window.__tvShellLibraryConnection;
    var pairedHostedPage = isAndroid && (window.HostedPairing || window.HostedAccessApi);
    var inspection = libraryConnection && window.HostedServerInspection;
    if (inspection) {
        var inspectionId = 0, waiting = null;
        function finishInspection(kind) {
            if (!waiting) return;
            clearTimeout(waiting.timer);
            waiting.resolve(kind);
            waiting = null;
        }
        inspection.onmessage = function (event) {
            var result = JSON.parse(event.data);
            if (waiting && result.id === waiting.id)
                finishInspection(['sources', 'token', 'pair', 'reconnect', 'access'].indexOf(result.kind) >= 0 ? result.kind : 'unknown');
        };
        api.inspectServer = function (apiUrl) {
            finishInspection('unknown');
            if (typeof apiUrl !== 'string' || !apiUrl || apiUrl.length > 2048) return Promise.resolve('unknown');
            return new Promise(function (resolve) {
                var id = String(++inspectionId);
                waiting = { id: id, resolve: resolve, timer: setTimeout(function () { finishInspection('unknown'); }, libraryConnection.origin ? 70000 : 10000) };
                try { inspection.postMessage(JSON.stringify({ id: id, apiUrl: apiUrl })); }
                catch (e) { finishInspection('unknown'); }
            });
        };
    }
    if (libraryConnection || pairedHostedPage) {
        api.disconnectLibrary = function () {
            if (!pairedHostedPage && !libraryConnection.origin && !libraryConnection.offline) return false;
            native('disconnectLibrary');
            return true;
        };
    }
    if (libraryConnection) {
        api.libraryConnection = function () {
            return {
                origin: libraryConnection.origin,
                savedOrigin: libraryConnection.savedOrigin,
                approvalOrigin: libraryConnection.approvalOrigin,
                offline: libraryConnection.offline,
                paired: libraryConnection.paired,
                canScanQr: libraryConnection.canScanQr
            };
        };
        api.scanLibraryQr = function () {
            if (!libraryConnection.canScanQr) return false;
            native('scanLibraryQr');
            return true;
        };
        if (window.HostedAccessApi && !libraryConnection.nas) {
            api.inviteAccessDevice = function () { native('inviteAccessDevice'); };
        }
        api.removeLibraryPairing = function () {
            if (!libraryConnection.paired) return false;
            native('removeLibraryPairing');
            return true;
        };
        api.pairLibrary = function (address, approvalAddress) {
            if (typeof address !== 'string' || !address.trim() || typeof approvalAddress !== 'string') return false;
            native('pairLibrary', address, approvalAddress);
            return true;
        };
        api.connectNasLibrary = function (apiUrl, needsToken) {
            native('connectNasLibrary', apiUrl, needsToken);
        };
        api.connectLibrary = function (address) {
            if (typeof address !== 'string' || !address.trim()) return false;
            native('connectLibrary', address);
            return true;
        };
    }

    /** Hand the current stream to an external Android player (VLC, ...). */
    api.openExternal = function () {
        var url = api.currentStreamUrl();
        if (!url) {
            native('toast', 'No stream to open');
            return false;
        }
        native('openExternal', url, lastMediaTitle || document.title || '');
        return true;
    };

    /** The stream the app is (trying to) play: video.js keeps the original
     *  source on its player object even when no tech could play it. */
    function videoJsSource() {
        var roots = document.querySelectorAll('.video-js');
        for (var i = 0; i < roots.length; i++) {
            var player = roots[i].player;
            if (!player) continue;
            try {
                var src = typeof player.currentSrc === 'function' ? player.currentSrc() : '';
                if (!src && player.cache_ && player.cache_.sources && player.cache_.sources.length) src = player.cache_.sources[0].src;
                if (src && /^(https?|rtsp|rtmp):/i.test(src)) return src;
            } catch (e) {
                /* ignore */
            }
        }
        return null;
    }

    api.currentStreamUrl = function () {
        var fromVjs = videoJsSource();
        if (fromVjs) return fromVjs;
        var media = activeVideo();
        if (media) {
            var src = media.currentSrc || media.getAttribute('src') || '';
            if (/^(https?|rtsp|rtmp):/i.test(src)) return src;
        }
        return lastMediaUrl;
    };

    api.state = function () {
        var active = document.activeElement;
        return {
            active: active && active !== document.body ? describe(active) : null,
            lastMediaUrl: lastMediaUrl,
            navDepth: navDepth,
            canGoBack: canGoBackInApp(),
            scope: navigationScope() === document ? 'document' : 'overlay'
        };
    };

    function describe(el) {
        var label = el.getAttribute('aria-label') || el.getAttribute('placeholder') || '';
        if (!label && el.labels && el.labels.length) label = el.labels[0].textContent.trim();
        if (!label && el.getAttribute('aria-labelledby')) {
            var byId = document.getElementById(el.getAttribute('aria-labelledby'));
            if (byId) label = byId.textContent.trim();
        }
        return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '') +
            (label ? '[' + label.slice(0, 40) + ']' : '') + (el.textContent ? ' "' + el.textContent.trim().slice(0, 40) + '"' : '');
    }

    // ------------------------------------------------ media URL tracking
    // Never a stream: provider APIs, metadata, artwork, subtitles, page assets,
    // and the API hosts the page itself calls (TMDB metadata, the update check).
    var NOT_STREAM_RE = /\/(player_api|portal|get)\.php|\.(json|xml|png|jpe?g|webp|gif|svg|ico|css|js|woff2?|ttf|vtt|srt)(\?|#|$)/i;
    var NOT_STREAM_HOST_RE = /^https?:\/\/(api\.themoviedb\.org|image\.tmdb\.org|api\.github\.com)(:\d+)?([\/?#]|$)/i;
    // Schemes a stream can have; only http(s) can be one of our own files.
    var STREAM_SCHEME_RE = /^(https?|rtmps?|rtsps?|mms|udp|rtp):/i;
    // What only ever follows a playlist or manifest inside an MSE session: fMP4 /
    // CMAF / WebM segments (an .mp4 or .webm file itself plays from the element's src).
    var SEGMENT_RE = /\.(m4s|m4v|m4a|m4f|cmfv|cmfa|cmft|mp4|webm)(\?|#|$)/i;

    function remember(set, url) {
        set.delete(url);
        set.add(url);
        if (set.size > 300) set.delete(set.values().next().value);
    }

    /**
     * Records a request the page made. `authoritative`: the media element's own
     * http(s) source, which is the stream by definition.
     */
    function noteMediaUrl(url, title, authoritative) {
        if (!url || typeof url !== 'string') return;
        if (/^blob:|^data:/i.test(url)) return;
        var absolute;
        var trimmed = url.trim();
        if (STREAM_SCHEME_RE.test(trimmed) && !/^https?:/i.test(trimmed)) {
            absolute = trimmed; // as written: URL() would drop the '@' of udp://@239.0.0.1:1234
        } else {
            try {
                absolute = new URL(url, location.href).href;
            } catch (e) {
                return;
            }
        }
        if (!STREAM_SCHEME_RE.test(absolute)) return;
        if (/^https?:/i.test(absolute) && absolute.indexOf(location.origin) === 0) return; // our own files/API
        if (!authoritative && (NOT_STREAM_RE.test(absolute) || NOT_STREAM_HOST_RE.test(absolute))) return;
        var recognised = MEDIA_URL_RE.test(absolute);
        if (authoritative) {
            session = null; // a native source replaces any MediaSource session
            prevSession = null;
            setStream(absolute, title);
            return;
        }
        if (!session) {
            if (recognised) setStream(absolute, title); // no MSE engine attached: latest wins
            return;
        }
        if (session.pinned) {
            if (recognised) remember(session.seen, absolute);
            return; // a segment, a variant or a refresh of the current stream
        }
        // First request of the session. An engine that re-attached for the same
        // stream (hls.js recoverMediaError, a shaka MediaSource reset) asks for a
        // variant or a segment it already fetched: keep the stream it had.
        if (prevSession && prevSession.pin && prevSession.seen.has(absolute)) {
            session.pinned = true;
            session.seen = prevSession.seen;
            remember(session.seen, absolute);
            setStream(prevSession.pin, null);
            return;
        }
        // A segment never starts a stream: wait for the playlist, manifest or raw stream.
        if (SEGMENT_RE.test(absolute)) return;
        // Anything else is the source the engine was given, whatever its shape
        // (extension-less or .php streams included).
        session.pinned = true;
        remember(session.seen, absolute);
        setStream(absolute, title);
    }

    function setStream(url, title) {
        lastMediaUrl = url;
        if (title) lastMediaTitle = title;
    }

    function isMediaSource(obj) {
        return !!obj && ((typeof MediaSource !== 'undefined' && obj instanceof MediaSource) ||
            (typeof ManagedMediaSource !== 'undefined' && obj instanceof ManagedMediaSource));
    }

    /**
     * Every MSE engine the app uses (hls.js, video.js VHS, shaka, mpegts.js)
     * attaches a new MediaSource through URL.createObjectURL before it requests
     * the source it was given: the playlist, the DASH manifest or the raw TS
     * stream. That first request is what an external player needs; the requests
     * after it are variants, segments and refreshes. Until the new session's
     * first request, the previous stream stays available (an engine recovering
     * from an error re-attaches without asking for its source again). The
     * session ends when its MediaSource closes, i.e. when the engine detaches
     * it from the element. Revoking the object URL means nothing: shaka does
     * that as soon as the source opens, while it plays. Installed before the
     * bundle runs: shaka keeps the createObjectURL it finds when its module
     * is evaluated.
     */
    function installMediaSourceTracking() {
        var urlApi = window.URL;
        if (!urlApi || typeof urlApi.createObjectURL !== 'function') return;
        var create = urlApi.createObjectURL;
        urlApi.createObjectURL = function (obj) {
            var objectUrl = create.apply(urlApi, arguments);
            try {
                if (isMediaSource(obj)) {
                    endSession();
                    var current = session = { pinned: false, seen: new Set() };
                    obj.addEventListener('sourceclose', function () {
                        if (session === current) endSession();
                    });
                }
            } catch (e) {
                /* ignore */
            }
            return objectUrl;
        };
    }

    /** Closes the current session, keeping its stream for a recovery match. */
    function endSession() {
        if (session && session.pinned) prevSession = { pin: lastMediaUrl, seen: session.seen };
        session = null;
    }

    /** A copied stream URL: the user's pick, unless an engine is playing a stream it already has. */
    function noteCopiedUrl(url) {
        if (session && session.pinned) return; // e.g. a catch-up URL copied while live TV plays
        lastMediaUrl = url;
        if (session) {
            session.pinned = true;
            remember(session.seen, url);
        }
    }

    function installNetworkTracking() {
        installMediaSourceTracking();
        var open = XMLHttpRequest.prototype.open;
        var send = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function (method, url) {
            try {
                this.__tvGetUrl = String(method).toUpperCase() === 'GET' ? String(url) : null;
            } catch (e) {
                /* ignore */
            }
            return open.apply(this, arguments);
        };
        // The URL is noted at send(), once the response type is known: HLS/DASH
        // engines (hls.js, video.js VHS) request playlists as text and media
        // segments as arraybuffer, and a segment is not "the stream" an external
        // player should get. (mpegts.js streams raw TS through fetch, below.)
        XMLHttpRequest.prototype.send = function () {
            try {
                var url = this.__tvGetUrl;
                var type = this.responseType;
                if (url && type !== 'arraybuffer' && type !== 'blob' && type !== 'json' && type !== 'document') noteMediaUrl(url);
            } catch (e) {
                /* ignore */
            }
            return send.apply(this, arguments);
        };
        if (window.fetch) {
            var fetchFn = window.fetch;
            window.fetch = function (input, init) {
                try {
                    var url = typeof input === 'string' ? input : input instanceof URL ? input.href : input && input.url;
                    if (!init || !init.method || String(init.method).toUpperCase() === 'GET') noteMediaUrl(url);
                } catch (e) {
                    /* ignore */
                }
                return fetchFn.apply(this, arguments);
            };
        }
        document.addEventListener('play', function (e) {
            var t = e.target;
            if (t && (t.tagName === 'VIDEO' || t.tagName === 'AUDIO')) {
                if (!foreground) { t.pause(); return; }
                currentVideo = t;
                noteMediaUrl(t.currentSrc || t.getAttribute('src'), null, true);
                lastMediaTitle = document.title;
            }
        }, true);
        var promptedFor = null, promptedRoot = null;
        /** One prompt per load attempt of a URL (the error event and the vjs-error mutation form one attempt). */
        function armPrompt(url, root) {
            if (url === promptedFor && root === promptedRoot) return false;
            promptedFor = url;
            promptedRoot = root;
            return true;
        }
        function offerAfterWebError(url, title, code, promptRoot) {
            if (url && armPrompt(url, promptRoot)) native('onPlaybackError', url, title, String(code));
        }
        document.addEventListener('error', function (e) {
            var t = e.target;
            if (!t || !(t.tagName === 'VIDEO' || t.tagName === 'AUDIO')) return;
            var failedSource = t.currentSrc || t.getAttribute('src');
            var failedAttempt = t.__tvLoadAttempt || 0;
            // Let the player settle (video.js reports its own error afterwards).
            setTimeout(function () {
                if (!t.isConnected || t.closest('[data-tv-inline-recovery]') || activeVideo() !== t ||
                    (t.__tvLoadAttempt || 0) !== failedAttempt ||
                    (t.currentSrc || t.getAttribute('src')) !== failedSource) return;
                var url = api.currentStreamUrl();
                var code = (t.error && t.error.code) || (hasPlayerError(t) ? 4 : 0);
                // 1 = aborted, 2 = network: the connection failed, not the format; an external
                // player would fail the same way.
                if (code < 3) return;
                lastMediaTitle = document.title;
                offerAfterWebError(url, lastMediaTitle || '', code, t.closest('.video-js'));
            }, 400);
        }, true);
        // The screen stays on only while something plays (the shell holds no wake lock otherwise).
        ['playing', 'pause', 'ended', 'emptied'].forEach(function (type) {
            document.addEventListener(type, function (e) {
                var t = e.target;
                if (!t || !(t.tagName === 'VIDEO' || t.tagName === 'AUDIO')) return;
                if (type === 'playing' && !t.__tvKeepWatch) {
                    // Leaving a player removes its element before it pauses or empties, and the
                    // events of a detached element never reach the document: listen on it too.
                    t.__tvKeepWatch = true;
                    ['pause', 'ended', 'emptied'].forEach(function (other) {
                        t.addEventListener(other, function () { syncKeepScreenOn(false); });
                    });
                }
                if (type === 'playing' && t.tagName === 'VIDEO') dropVjsSeekBar(t);
                syncKeepScreenOn(type === 'playing');
            }, true);
        });
        // Back in Media3 (the TV's default player) is Back in the app's player: the app keeps
        // its web player off and tells us, and we close a movie (focus on Play) or leave the
        // channel stopped on its entry, where OK opens it in Media3 again.
        document.addEventListener('tvshell-media3-closed', function (event) {
            if (touchLayout) return;
            var entry = lastActivated;
            if (!(event.detail && event.detail.live)) {
                closeInlinePlayer(true, entry);
                return;
            }
            if (entry) leaveChannel(entry);
        });
        document.addEventListener('iptvnator:playback-issue', function (event) {
            var code = event.detail && event.detail.code;
            if (code !== 'unsupported-codec' && code !== 'unsupported-container' &&
                code !== 'media-decode-error') return;
            if (event.target instanceof Element && event.target.closest('[data-tv-inline-recovery]')) return;
            var url = api.currentStreamUrl();
            var root = currentVideo && currentVideo.closest ? currentVideo.closest('.video-js') : null;
            offerAfterWebError(url, document.title || '', 4, root);
        });
        // video.js never sets the <video> src when no tech accepts the source
        // (raw .ts streams): it flags its root with `vjs-error` instead.
        var vjsObserver = new MutationObserver(function (mutations) {
            for (var i = 0; i < mutations.length; i++) {
                var el = mutations[i].target;
                if (el.nodeType !== 1 || !el.classList || !el.classList.contains('video-js') || !el.classList.contains('vjs-error')) continue;
                // No error-code filter here: video.js reports a manifest the page may not read
                // (no CORS headers, the common case on a TV) as a network error, and an external
                // player, which has no CORS, is exactly what plays it.
                if (el.closest('[data-tv-inline-recovery]')) continue;
                var url = videoJsSource();
                lastMediaTitle = document.title;
                offerAfterWebError(url, lastMediaTitle || '', 4, el);
            }
        });
        vjsObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'], subtree: true });
        document.addEventListener('loadstart', function (e) {
            var t = e.target;
            if (t && (t.tagName === 'VIDEO' || t.tagName === 'AUDIO')) {
                t.__tvLoadAttempt = (t.__tvLoadAttempt || 0) + 1;
                currentVideo = t;
                noteMediaUrl(t.currentSrc || t.getAttribute('src'), null, true);
                promptedFor = null; // a new load attempt may prompt once more
                promptedRoot = null;
                if (t.tagName === 'VIDEO') setTimeout(function () { dropVjsSeekBar(t); }, 0);
            }
        }, true);
    }

    /** The app runs video.js with `controls: false` (it draws its own controls), yet video.js
     *  still updates the hidden seek bar every 30 ms while a stream plays (two animation frames,
     *  a layout read, a time tooltip): about a third of the main thread at Stick speed. Drop that
     *  one component once the player is ready (plugins add their buttons to the bar then); the rest
     *  of the bar stays, so Player#reset() and the control-bar plugins keep working. A player that
     *  shows its own chrome (shared controls switched off) keeps everything. */
    function dropVjsSeekBar(video) {
        var root = video.closest && video.closest('.video-js');
        var p = root && root.player;
        if (!p || p.__tvSeekBarDropped || typeof p.ready !== 'function') return;
        p.__tvSeekBarDropped = true;
        p.ready(function () {
            try {
                if (p.controls()) return;
                var bar = p.getChild('ControlBar');
                var pc = bar && bar.getChild('ProgressControl');
                if (!pc) return;
                bar.removeChild(pc);
                pc.dispose();
                bar.progressControl = undefined; // Player#resetProgressBar_ reads it
            } catch (e) {
                log('vjs seek bar: ' + e);
            }
        });
    }

    /** "Copy stream URL" is the app's documented fallback for streams the
     *  browser cannot play — on a TV that becomes "open in an external player". */
    function installClipboardHook() {
        var clip = navigator.clipboard;
        var original = clip && typeof clip.writeText === 'function' ? clip.writeText.bind(clip) : null;
        var writeText = function (text) {
            try {
                if (typeof text === 'string' && /^(https?|rtsp|rtmp|udp|rtp|mms):\/\//i.test(text.trim())) {
                    noteCopiedUrl(text.trim());
                    native('onUrlCopied', text.trim(), lastMediaTitle || document.title || '');
                }
            } catch (e) {
                /* ignore */
            }
            if (original) return original(text).catch(function () { /* clipboard may be unavailable on TV */ });
            return Promise.resolve();
        };
        try {
            if (clip) {
                Object.defineProperty(clip, 'writeText', { value: writeText, configurable: true });
            } else {
                Object.defineProperty(navigator, 'clipboard', { value: { writeText: writeText, readText: function () { return Promise.resolve(''); } }, configurable: true });
            }
        } catch (e) {
            log('clipboard hook failed: ' + e);
        }
        // Angular CDK's clipboard copies through a hidden textarea and
        // document.execCommand('copy'): that path raises a `copy` event.
        document.addEventListener('copy', function (e) {
            try {
                var t = e.target;
                var text = (t && typeof t.value === 'string' && t.value) || (window.getSelection ? window.getSelection().toString() : '');
                text = (text || '').trim();
                if (/^(https?|rtsp|rtmp|udp|rtp|mms):\/\/\S+$/i.test(text)) {
                    noteCopiedUrl(text);
                    native('onUrlCopied', text, lastMediaTitle || document.title || '');
                }
            } catch (err) {
                /* ignore */
            }
        }, true);
    }

    // ------------------------------------------------------- navigation
    /** True when the previous history entry belongs to this document (the test the
     *  workspace header uses); navDepth is the fallback without the Navigation API. */
    function canGoBackInApp() {
        var nav = window.navigation;
        if (nav && nav.currentEntry && typeof nav.entries === 'function') {
            var index = nav.currentEntry.index;
            var prev = index > 0 ? nav.entries()[index - 1] : null;
            return !!(prev && prev.sameDocument);
        }
        return navDepth > 0;
    }

    function installHistoryTracking() {
        var pushState = history.pushState;
        history.pushState = function () {
            navDepth += 1;
            var result = pushState.apply(this, arguments);
            onRouteChange('push');
            scheduleRefocus();
            return result;
        };
        window.addEventListener('popstate', function () {
            if (navDepth > 0) navDepth -= 1;
            onRouteChange('pop');
            scheduleRefocus();
        });
    }

    // ------------------------------------------------------ open and return
    // OK that opens a page (a movie, a series, a search result, Settings) lands on that page's main
    // action (Play / Continue) as soon as it is drawn, however long that takes; Back to the page it
    // was opened from lands on the entry that opened it. While a page settles there is no "nearby"
    // refocus: on a slow TV the details are not drawn yet and the nearest element is the rail.
    var PRIMARY_SELECTOR = 'button.play-btn:not(.play-btn--secondary)';
    var SETTLE_MS = 10000;
    var pendingOpen = null; // the entry OK was pressed on, until its page opens (or it is replaced)
    var opened = [];        // entries that opened a page, newest last: { path, tag, label, rect }
    var lastActivated = null;
    var settling = null;
    var lastUserKeyAt = 0;

    function entryLabel(el) {
        return (el.getAttribute('aria-label') || el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    }

    function isActionable(el) {
        return !!el && el !== document.body && el.isConnected && !isContainerFocus(el) &&
            (NATIVE_FOCUSABLE.test(el.tagName) || el.hasAttribute(MADE_FOCUSABLE) || el.hasAttribute('tabindex') ||
                INTERACTIVE_ROLE.test(el.getAttribute('role') || ''));
    }

    /** OK on `el`: remember it, and follow it when it is replaced without a page change (a channel). */
    function noteActivation(el) {
        if (touchLayout || !el || el === document.body || el.closest('.cdk-overlay-container')) return;
        // OK on the player's own controls (play/pause, the timeline...) opens nothing.
        if (el.closest(SURFACE_SELECTOR)) return;
        var entry = { el: el, path: location.pathname, tag: el.tagName, label: entryLabel(el), rect: rectOf(el), at: performance.now() };
        pendingOpen = entry;
        lastActivated = entry;
        channelMoved = false; // a step left unanswered (one channel) must not claim this channel
        // OK on the very channel Back stopped plays it again (tv-shell-playback-stop); another
        // channel lifts the stop by itself, with its new stream.
        if (stoppedChannel && (entry.label === stoppedChannel.label ||
                (stoppedChannel.label.length > 3 && entry.label.indexOf(stoppedChannel.label) !== -1) ||
                (entry.label.length > 3 && stoppedChannel.label.indexOf(entry.label) !== -1))) {
            stoppedChannel = null;
            window.dispatchEvent(new CustomEvent('tvshell-resume-playback'));
        }
        watchPlayback(entry);
        var checks = 0;
        var watch = setInterval(function () {
            checks += 1;
            if (pendingOpen !== entry || checks > 16) {
                clearInterval(watch);
                return;
            }
            if (!entry.el.isConnected && location.pathname === entry.path) {
                // The list was redrawn around the opened entry (a channel's player layout): stay on
                // it. A page change still to come (the router updates the address after the new
                // page is in place) keeps `pendingOpen` and takes over with the main action.
                clearInterval(watch);
                settle(function () { return returnTo(entry, true); });
            }
        }, 125);
    }

    /**
     * A new history entry (`push`) right after OK opens a page, also when the address stays the
     * same (Recently viewed and Favorites open the details over the list); otherwise, and on
     * `pop`, a page an entry was opened from is a return to that entry.
     */
    function onRouteChange(kind) {
        var path = location.pathname;
        var open = pendingOpen && performance.now() - pendingOpen.at < 3000 ? pendingOpen : null;
        pendingOpen = null;
        // OK on the top bar's Back navigates back too: that is a return, not an open.
        if (open && open.el.closest && open.el.closest(HEADER_SELECTOR) && open.el.matches('[data-tv-back],.header-back,[data-test-id="workspace-header-back"]')) open = null;
        if (!(kind === 'push' && open)) {
            for (var i = opened.length - 1; i >= 0; i--) {
                if (opened[i].path !== path) continue;
                var back = opened[i];
                opened.length = i;
                settle(function () { return returnTo(back, false); });
                return;
            }
        }
        if (kind === 'push' && open) {
            opened.push({ path: open.path, tag: open.tag, label: open.label, rect: open.rect });
            if (opened.length > 30) opened.shift();
            var since = performance.now();
            settle(function () {
                if (focusPrimary()) return true;
                // A page without a main action (a category, a Settings section) keeps a deliberate focus.
                return performance.now() - since > 1500 && isActionable(document.activeElement) &&
                    zoneOf(document.activeElement, document.querySelector(RAIL_SELECTOR), null) !== 'rail';
            });
        }
    }

    /** Repeat `step` until it reports done, a key is pressed or SETTLE_MS pass; no nearby refocus meanwhile. */
    function settle(step) {
        if (settling) clearInterval(settling.timer);
        var own = { started: performance.now(), timer: 0 };
        own.timer = setInterval(function () {
            var done = lastUserKeyAt > own.started || performance.now() - own.started > SETTLE_MS || step();
            if (!done) return;
            clearInterval(own.timer);
            if (settling === own) settling = null;
            scheduleRefocus();
        }, 100);
        settling = own;
    }

    /** The page's main action, once it is drawn and enabled. */
    function focusPrimary() {
        // A dialog or a menu opened instead of a page: it keeps its own focus.
        if (navigationScope() !== document) return true;
        var list = document.querySelectorAll(PRIMARY_SELECTOR);
        for (var i = 0; i < list.length; i++) {
            var button = list[i];
            if (button.closest(RAIL_SELECTOR) || button.closest(HEADER_SELECTOR) || button.closest('.cdk-overlay-container')) continue;
            if (isDisabled(button) || !isShown(button) || !inView(button.getBoundingClientRect())) continue;
            if (document.activeElement !== button) setFocus(button);
            return true;
        }
        return false;
    }

    /** Focus the element `entry` describes: the same tag and label, nearest its old place. `loose`: label containment. */
    function returnTo(entry, loose) {
        if (navigationScope() !== document) return true; // a dialog or a menu keeps its own focus
        var nodes = document.querySelectorAll(CANDIDATE_SELECTOR);
        var best = null, bestScore = Infinity;
        for (var i = 0; i < nodes.length; i++) {
            var node = nodes[i];
            if (node.closest('.cdk-overlay-container')) continue;
            var label = entryLabel(node);
            var exact = node.tagName === entry.tag && label === entry.label;
            if (!exact && !(loose && entry.label.length > 3 && label.indexOf(entry.label) !== -1)) continue;
            if (isDisabled(node) || !isShown(node)) continue;
            var r = node.getBoundingClientRect();
            if (r.width < 2 || r.height < 2) continue;
            var dx = r.left - entry.rect.left, dy = r.top - entry.rect.top;
            var score = (exact ? 0 : 1e9) + dx * dx + dy * dy;
            if (score < bestScore) {
                bestScore = score;
                best = node;
            }
        }
        if (!best) return false;
        if (document.activeElement !== best) setFocus(best);
        return true;
    }

    // ------------------------------------------- fullscreen playback (TV layout)
    // OK that starts a channel, a movie or an episode puts its player in real fullscreen with that
    // same key press (the browser allows it for about 5 s after a real key): black, with a loading
    // ring until the picture moves. A stall shows the ring again after 1 s; no start within 15 s,
    // or an error, shows a message. Back stops a live channel for real (the app removes the
    // engine, so the provider connection closes: many providers allow one) and closes a movie or
    // an episode; then the focus returns to its entry. Fullscreen refused (too late, or by the
    // WebView): the player fills the screen with CSS instead.
    var SURFACE_SELECTOR = 'app-web-player-view';
    var PLAY_START_MS = 15000;
    var PLAY_STALL_MS = 1000;
    var FULLSCREEN_WINDOW_MS = 4500;
    var FILL_CLASS = 'tv-shell-fill';
    var playSession = null;
    var stoppedChannel = null; // { label }: the live channel Back stopped, until OK on it again

    var PLAYBACK_TEXT = {
        es: {
            failed: 'No se pudo reproducir.', back: 'Pulsa Atrás para volver.',
            rewind: 'Toca dos veces para retroceder', forward: 'Toca dos veces para adelantar',
            jump: 'OK para saltar · Atrás para cancelar',
            exit: 'Pulsa Atrás otra vez para salir',
            left: 'quedan {n} min'
        },
        en: {
            failed: 'This could not be played.', back: 'Press Back to return.',
            rewind: 'Press twice to rewind', forward: 'Press twice to fast-forward',
            jump: 'OK to jump · Back to cancel',
            exit: 'Press Back again to exit',
            left: '{n} min left'
        }
    };

    function playbackText(key) {
        var lang = String(document.documentElement.getAttribute('lang') || navigator.language || 'en').slice(0, 2).toLowerCase();
        return (PLAYBACK_TEXT[lang] || PLAYBACK_TEXT.en)[key];
    }

    function playerVideos() {
        var list = [];
        var nodes = document.querySelectorAll(SURFACE_SELECTOR + ' video');
        for (var i = 0; i < nodes.length; i++) list.push({ video: nodes[i], src: nodes[i].currentSrc || nodes[i].getAttribute('src') || '' });
        return list;
    }

    /** After OK: does a player start (a new video, or a new stream in the same one) within the fullscreen window? */
    function watchPlayback(entry) {
        if (touchLayout || !entry || /^(VIDEO|AUDIO)$/.test(entry.tag) || document.fullscreenElement) return;
        var before = playerVideos();
        var timer = setInterval(function () {
            if (lastActivated !== entry || performance.now() - entry.at > FULLSCREEN_WINDOW_MS) {
                clearInterval(timer);
                return;
            }
            var now = playerVideos();
            for (var i = 0; i < now.length; i++) {
                var old = null;
                for (var j = 0; j < before.length; j++) if (before[j].video === now[i].video) old = before[j];
                if (old && (!now[i].src || now[i].src === old.src)) continue;
                clearInterval(timer);
                startPlaySession(now[i].video, entry);
                return;
            }
        }, 100);
    }

    function startPlaySession(video, entry) {
        endPlaySession();
        var surface = video.closest(SURFACE_SELECTOR);
        if (!surface) return;
        var now = performance.now();
        var session = {
            surface: surface, kind: video.closest('app-portal-inline-player') ? 'vod' : 'live', opener: entry,
            createdAt: now, started: false, lastTime: null, lastProgressAt: now, mode: null, overlay: null,
            filled: false, wasFull: false, timer: 0
        };
        playSession = session;
        if (!document.fullscreenElement) {
            if (now - entry.at > FULLSCREEN_WINDOW_MS || typeof surface.requestFullscreen !== 'function') {
                fillScreen(session);
            } else {
                // Still inside the OK's user activation: the app's own surface (video, controls and all).
                var request;
                try {
                    request = surface.requestFullscreen();
                } catch (e) {
                    request = null;
                }
                if (request && request.catch) request.catch(function () { if (playSession === session) fillScreen(session); });
                setTimeout(function () {
                    if (playSession === session && !document.fullscreenElement) fillScreen(session);
                }, 700);
            }
        }
        setPlayMode(session, 'loading');
        session.timer = setInterval(tickPlay, 250);
    }

    /** Option B: the player covers the screen with CSS (fullscreen was refused). */
    function fillScreen(session) {
        if (session.filled) return;
        session.filled = true;
        session.surface.classList.add(FILL_CLASS);
        setPlayMode(session, session.mode || 'loading', true);
    }

    function sessionVideo(session) {
        return session.surface.isConnected ? session.surface.querySelector('video') : null;
    }

    function inPlaybackScreen(session) {
        return session.filled || (!!document.fullscreenElement && document.fullscreenElement.contains(session.surface)) ||
            document.fullscreenElement === session.surface;
    }

    /** loading: black with the ring · stalled: the ring over the picture · error: the message · none. */
    function setPlayMode(session, mode, force) {
        if (session.mode === mode && !force) return;
        session.mode = mode;
        if (!session.overlay) {
            session.overlay = document.createElement('div');
            session.overlay.className = 'tv-shell-playback';
            session.overlay.setAttribute('aria-live', 'polite');
        }
        var overlay = session.overlay;
        var host = document.fullscreenElement && document.fullscreenElement.contains(session.surface) ? document.fullscreenElement : session.surface;
        if (overlay.parentNode !== host) host.appendChild(overlay);
        overlay.setAttribute('data-mode', mode);
        overlay.textContent = '';
        if (mode === 'loading' || mode === 'stalled') {
            var ring = document.createElement('div');
            ring.className = 'tv-shell-playback__ring';
            overlay.appendChild(ring);
        } else if (mode === 'error') {
            var message = document.createElement('div');
            message.className = 'tv-shell-playback__message';
            message.textContent = playbackText('failed');
            var hint = document.createElement('small');
            hint.textContent = playbackText('back');
            message.appendChild(hint);
            overlay.appendChild(message);
        }
    }

    /**
     * The web player opens a live channel that stopped again by itself, quietly
     * (web-player-live-reconnect.ts): the ring while it lasts, never the message, whatever the
     * old engine showed before it left. Each attempt has the 15 s to start of a new channel.
     */
    var LIVE_RECONNECT_EVENT = 'tvshell-live-reconnect';
    function onLiveReconnect(event) {
        var detail = event.detail || {};
        channelLog(detail.reconnecting ? 'live reconnect ' + detail.attempt + '/' + detail.of
            : 'live reconnect over after ' + detail.attempt);
        var session = playSession;
        if (!session) return;
        session.reconnecting = !!detail.reconnecting;
        session.createdAt = session.lastProgressAt = performance.now();
        if (session.reconnecting) setPlayMode(session, 'loading');
    }

    function tickPlay() {
        var session = playSession;
        if (!session) return;
        if (session.reconnecting) {
            setPlayMode(session, 'loading');
            return;
        }
        var video = sessionVideo(session);
        if (!video) {
            // No <video> for a moment: the app is swapping engines or Media3 has the stream (the
            // gear's "Player"). The session ends only when the player leaves the page.
            if (!session.surface.isConnected) endPlaySession();
            return;
        }
        var full = inPlaybackScreen(session);
        if (full) session.wasFull = true;
        else if (session.wasFull) {
            // Fullscreen was left another way (the app's own button): the session ends with it.
            endPlaySession();
            return;
        }
        if (controlsHidden(session)) session.controlsOpen = false;
        var now = performance.now();
        var t = video.currentTime;
        if (session.lastTime === null || Math.abs(t - session.lastTime) > 0.04) {
            if (session.lastTime !== null && !video.paused) session.started = true;
            session.lastTime = t;
            session.lastProgressAt = now;
        }
        var failed = !!video.error || hasPlayerError(video);
        var mode;
        if (failed) mode = 'error';
        else if (!session.started) mode = now - session.createdAt > PLAY_START_MS ? 'error' : 'loading';
        else if (!video.paused && !video.ended && now - session.lastProgressAt > PLAY_STALL_MS) mode = 'stalled';
        else mode = 'none';
        setPlayMode(session, mode);
    }

    function endPlaySession() {
        var session = playSession;
        if (!session) return null;
        playSession = null;
        clearInterval(session.timer);
        if (session.overlay && session.overlay.parentNode) session.overlay.parentNode.removeChild(session.overlay);
        if (session.filled) session.surface.classList.remove(FILL_CLASS);
        if (channelStep) clearTimeout(channelStep.timer);
        channelStep = null;
        hideChannelStrip();
        return session;
    }

    var EXIT_PLAYBACK_MS = 3000;
    var exitPlaybackUntil = 0; // until when a second Back leaves the fullscreen playback

    /** First Back on the picture: the controls, and "press Back again to exit" for 3 s. */
    function armPlaybackExit(session) {
        exitPlaybackUntil = performance.now() + EXIT_PLAYBACK_MS;
        // A live channel: Back closes the controls instead (Up/Down change the channel again at
        // once); a movie or an episode shows them, to pause or seek before leaving.
        if (session.kind === 'live') hidePlayerControls(session);
        else showPlayerControls(session);
        showTimelineNote(session.surface, playbackText('exit'), EXIT_PLAYBACK_MS);
    }

    /** Closes the player's controls now (player-controls listens on the window) and focuses the picture. */
    function hidePlayerControls(session) {
        session.controlsOpen = false;
        window.dispatchEvent(new CustomEvent('tvshell-hide-controls'));
        var video = sessionVideo(session);
        if (video && ensureFocusable(video)) setFocus(video, { silent: true });
    }

    /** The close button of a panel open in the playing player (the gear's settings). */
    function playerPanelClose() {
        var session = playSession;
        if (!session || !inPlaybackScreen(session)) return null;
        var close = session.surface.querySelector('[data-test-id="player-settings-close"]');
        return close && isShown(close) ? close : null;
    }

    /** Back while a started channel, movie or episode is on screen. */
    function backFromPlayback() {
        var session = playSession;
        if (!session || !inPlaybackScreen(session)) return false;
        endPlaySession();
        if (document.fullscreenElement) document.exitFullscreen().catch(function () { /* ignore */ });
        var opener = session.opener;
        if (session.kind === 'vod' && closeInlinePlayer(true, opener)) return true;
        // A live channel: the app removes its engine (tv-shell-playback-stop), which closes the stream.
        var video = session.surface.querySelector('video');
        if (video) video.pause();
        (video || session.surface).dispatchEvent(new CustomEvent('tvshell-stop-playback', { bubbles: true }));
        leaveChannel(opener);
        return true;
    }

    // ------------------------------------------------------------ channel up/down
    // The live page picks the channel (tv-shell-channel-bridge.ts), as for Media3's Up/Down, and
    // answers with its number and name. The old channel stops first and the next one is asked for
    // once its connection is gone: many providers allow only one.
    var CHANNEL_STEP_EVENT = 'iptvnator:android-channel-step';
    var CHANNEL_INFO_EVENT = 'iptvnator:tv-channel-info';
    // Above the slowest rhythm measured on the TV Box S remote (270 ms); as Media3's ChannelZapper.
    var CHANNEL_GAP_MS = 300;
    var CHANNEL_ANSWER_MS = 3000;
    var CHANNEL_STRIP_MS = 5000;
    var channelStep = null;  // { timer, steps }: a web player's channel change on its way
    var channelTitle = '';   // the live page's current channel: "4. Name"
    var channelMoved = false; // Up/Down was pressed and the new channel's name has not arrived yet
    var channelStrip = null, channelStripTimer = 0;

    /** Channel up/down diagnostics in the TV's logcat (fixed words, never channel names). */
    function channelLog(text) {
        if (isAndroid) native('channelLog', text);
        else log('[channel] ' + text);
    }

    /** Sends a step to the live page. True when there is one listening. */
    function askChannel(dir, probe) {
        return !window.dispatchEvent(new CustomEvent(CHANNEL_STEP_EVENT, {
            cancelable: true, detail: { direction: dir, probe: probe }
        }));
    }

    /**
     * Does Up/Down change the channel now? Live, in fullscreen, with the controls hidden or only
     * shown by the player itself while a channel starts: once OK (or Left/Right, or Back) opened
     * them, the arrows are theirs until they hide.
     */
    function canStepChannel(active, session, dir) {
        if (!session || session.kind !== 'live' || !inPlaybackScreen(session)) return false;
        if (!controlsHidden(session) && (session.controlsOpen || !onPicture(active, session))) return false;
        // A catch-up programme has a timeline: it is watched like a movie.
        if (session.surface.querySelector(TIMELINE_SELECTOR)) return false;
        return askChannel(dir, true);
    }

    function stepChannel(session, dir) {
        // One change at a time; presses meanwhile are added to it, so none is lost.
        if (channelStep) {
            channelStep.steps += dir === 'up' ? 1 : -1;
            channelLog(dir + ' added to the change on its way (' + channelStep.steps + ')');
            // Not asked yet: the page is asked CHANNEL_GAP_MS after the last press, not the first, so
            // the provider never sees a channel in between.
            if (!channelStep.asked) {
                clearTimeout(channelStep.timer);
                channelStep.timer = setTimeout(channelStep.ask, CHANNEL_GAP_MS);
            }
            return;
        }
        channelLog(dir + ': stopping the channel');
        var own = channelStep = { timer: 0, steps: dir === 'up' ? 1 : -1, asked: false, ask: null };
        session.controlsOpen = false;
        exitPlaybackUntil = 0;
        hideTimelineNote();
        // The new channel starts like the first one: black with the ring, 15 s to start.
        session.createdAt = session.lastProgressAt = performance.now();
        session.started = false;
        session.lastTime = null;
        setPlayMode(session, 'loading');
        session.surface.dispatchEvent(new CustomEvent('tvshell-stop-playback', { bubbles: true }));
        own.ask = function () {
            if (channelStep !== own) return;
            own.asked = true;
            if (playSession !== session) {
                channelStep = null;
                return;
            }
            var steps = own.steps;
            own.steps = 0;
            channelLog('asking the page for ' + steps + ' channel(s)');
            for (var i = Math.abs(steps); i > 0; i--) askChannel(steps > 0 ? 'up' : 'down', false);
            // The new stream lifts the stop by itself. No answer (a category with one channel, or
            // an Up and a Down that cancel out): the same channel plays again.
            own.timer = setTimeout(function () {
                if (channelStep !== own) return;
                channelLog('no new channel from the page: the same one again');
                channelStep = null;
                channelMoved = false;
                window.dispatchEvent(new CustomEvent('tvshell-resume-playback'));
            }, steps ? CHANNEL_ANSWER_MS : 0);
        };
        own.timer = setTimeout(own.ask, CHANNEL_GAP_MS);
    }

    /** The live page's channel and programme (also its guide's updates while it plays). */
    function onChannelInfo(event) {
        var info = event.detail || {};
        var moved = channelMoved && !!info.name && info.title !== channelTitle;
        channelTitle = info.title || '';
        // Back returns to the entry of the channel now on screen, not to the one OK was pressed on.
        if (lastActivated && info.name && (moved || lastActivated.first)) {
            lastActivated = {
                el: null, path: lastActivated.path, tag: lastActivated.tag, label: info.name,
                rect: lastActivated.rect, at: lastActivated.at, first: lastActivated.first || lastActivated
            };
            if (playSession) playSession.opener = lastActivated;
        }
        if (!moved) {
            // The rest of the change (Favorites sends the number before the name) or the guide's
            // programme: it completes the strip on screen.
            if (channelStrip && channelStrip.parentNode) paintChannelStrip(info);
            return;
        }
        channelMoved = false;
        var late = channelStep ? channelStep.steps : 0;
        channelLog('new channel on screen' + (late ? ', then ' + late + ' more' : ''));
        if (channelStep) clearTimeout(channelStep.timer);
        channelStep = null;
        if (!playSession || !inPlaybackScreen(playSession)) return; // Media3 shows its own strip
        paintChannelStrip(info);
        clearTimeout(channelStripTimer);
        channelStripTimer = setTimeout(hideChannelStrip, CHANNEL_STRIP_MS);
        if (late) {
            stepChannel(playSession, late > 0 ? 'up' : 'down');
            channelStep.steps = late;
        }
    }

    /**
     * The channel card (CSS `.tv-shell-channel-strip`). `info` is the live page's message: `name`,
     * `title` ("4. Name"), `programme` ("Programme · 20:00–21:00"), and from the newer pages also
     * `number`, `logo` (http/https), `initials`, `epgTitle`, `epgStart`/`epgEnd` (ms) and `colours`
     * (only its `progressRail` is used here: the rest follows the theme's variables). An older
     * message has only the first three: its title and programme, the initials of its name, no bar.
     */
    function paintChannelStrip(info) {
        if (!channelStrip) {
            channelStrip = document.createElement('div');
            channelStrip.className = 'tv-shell-channel-strip';
            channelStrip.setAttribute('role', 'status');
        }
        // ES5: one declaration (each `var` statement counts in the lint).
        var name = String(info.name || ''),
            number = typeof info.number === 'number' && info.number > 0 && info.number % 1 === 0 ? info.number : 0,
            text = part('div', 'text'), title = part('div', 'title'),
            start = typeof info.epgStart === 'number' ? info.epgStart : NaN,
            end = typeof info.epgEnd === 'number' ? info.epgEnd : NaN,
            now = Date.now(), timed = end > start && now >= start && now < end,
            line = String(info.programme || info.epgTitle || ''),
            left = timed ? playbackText('left').replace('{n}', String(Math.max(1, Math.ceil((end - now) / 60000)))) : '',
            rail = timed ? part('div', 'rail') : null,
            host = document.fullscreenElement || (playSession && playSession.surface);
        channelStrip.textContent = '';
        channelStrip.setAttribute('data-title', info.title || name);
        channelStrip.appendChild(channelLogo(info.logo, info.initials || initialsOf(name)));

        if (number) {
            title.appendChild(part('span', 'number', String(number)));
            title.appendChild(document.createTextNode(name));
        } else {
            title.textContent = info.title || name;
        }
        text.appendChild(title);
        if (left) line = line ? line + ' · ' + left : left;
        if (line) text.appendChild(part('div', 'programme', line));
        if (rail) {
            // The page's bridge sends plain #RRGGBB; anything else keeps the theme's rail.
            if (info.colours && /^#[0-9a-f]{6}$/i.test(info.colours.progressRail)) rail.style.background = info.colours.progressRail;
            rail.appendChild(part('div', 'bar')).style.width = Math.round((now - start) / (end - start) * 1000) / 10 + '%';
            text.appendChild(rail);
        }
        channelStrip.appendChild(text);
        if (host && channelStrip.parentNode !== host) host.appendChild(channelStrip);
    }

    /** A part of the channel card: `tv-shell-channel-strip__<name>`. */
    function part(tag, name, text) {
        var el = document.createElement(tag);
        el.className = 'tv-shell-channel-strip__' + name;
        if (text) el.textContent = text;
        return el;
    }

    /**
     * As the page and Media3 do: two words or more → the first letter of the first two ("News 24"
     * → "N2"); one word → its first two letters ("Sport" → "SP"). A list number in front ("4. ")
     * does not count.
     */
    function initialsOf(name) {
        var kept = name.replace(/^\s*\d+\.\s*/, '').split(/\s+/).filter(Boolean);
        return (kept.length > 1 ? kept[0].charAt(0) + kept[1].charAt(0) : (kept[0] || '').slice(0, 2)).toUpperCase();
    }

    var LOGO_WAIT_MS = 3000,
        channelLogoState = null; // { src, failed, loaded, timer, show }: the last logo asked for

    /**
     * The logo's circle: the logo, or the initials while it loads, when it fails or when it takes
     * more than LOGO_WAIT_MS. Its address is never logged.
     */
    function channelLogo(src, initials) {
        var letters = String(initials || '').slice(0, 2).toUpperCase(),
            circle = part('div', 'logo', letters), img = document.createElement('img'),
            state = channelLogoState;
        circle.setAttribute('aria-hidden', 'true');
        src = typeof src === 'string' && /^https?:\/\//i.test(src) ? src : '';
        if (!src) return circle;
        // One wait per address, from the first time it is asked for: a repaint (the guide's
        // updates) does not give it 3 s more, and a logo later than that never replaces the initials.
        if (!state || state.src !== src) {
            if (state) clearTimeout(state.timer);
            state = channelLogoState = { src: src, failed: false, loaded: false, timer: 0, show: null };
            state.timer = setTimeout(function () {
                if (state.loaded) return;
                state.failed = true;
                if (state.show) state.show(false);
            }, LOGO_WAIT_MS);
        }
        if (state.failed) return circle;
        /** On this circle: the picture (true) or the initials again (false). */
        function show(ok) {
            if (img.parentNode !== circle) return;
            if (ok) {
                circle.textContent = '';
                img.style.display = '';
                circle.appendChild(img);
            } else {
                circle.removeChild(img);
                circle.textContent = letters;
            }
        }
        state.show = show;
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        img.onerror = function () {
            if (channelLogoState !== state || state.loaded) return;
            state.failed = true;
            clearTimeout(state.timer);
            show(false);
        };
        img.onload = function () {
            if (channelLogoState !== state || state.failed) return;
            state.loaded = true;
            clearTimeout(state.timer);
            show(true);
        };
        // The initials stay until the picture is there.
        img.style.display = 'none';
        circle.appendChild(img);
        img.src = src;
        if (state.loaded) show(true);
        return circle;
    }

    function hideChannelStrip() {
        clearTimeout(channelStripTimer);
        if (channelStrip && channelStrip.parentNode) channelStrip.parentNode.removeChild(channelStrip);
    }

    /**
     * Back on a live channel (web player or Media3): the live page lets the channel go and shows
     * the list it was opened from, without the player and its guide (tv-shell-channel-bridge.ts);
     * the focus goes to the channel's entry. A page that does not listen keeps it stopped there.
     */
    function leaveChannel(entry) {
        stoppedChannel = { label: entry.label };
        window.dispatchEvent(new CustomEvent('tvshell-leave-channel'));
        // Opened from another page (Search opens the channel in Live TV): that page again; its
        // return (onRouteChange) puts the focus back on the entry OK was pressed on.
        if (entry.path && entry.path !== location.pathname && canGoBackInApp()) {
            history.back();
            return;
        }
        returnToChannel(entry);
    }

    /** Focus the entry of the channel that just stopped, or the one it was opened from. */
    function returnToChannel(entry) {
        var since = performance.now();
        settle(function () {
            if (entry.el && entry.el.isConnected && isShown(entry.el)) {
                setFocus(entry.el);
                return true;
            }
            if (returnTo(entry, true)) return true;
            // A long list may not have the new channel's row drawn.
            var first = performance.now() - since > 1500 && entry.first;
            return !!first && returnTo(first, true);
        });
    }

    /** Is the focus on the picture (not on one of the player's controls)? */
    function onPicture(active, session) {
        return !active || active === document.body || active.tagName === 'VIDEO' || active === session.surface ||
            !session.surface.contains(active) || isContainerFocus(active);
    }

    /** Are the app's shared controls hidden right now (auto-hidden while playing)? */
    function controlsHidden(session) {
        var bar = session.surface.querySelector('.player-controls__bar');
        return !!bar && !bar.classList.contains('player-controls__bar--visible');
    }

    /** OK or any arrow on the picture: show the controls and land on play/pause. */
    function showPlayerControls(session) {
        var video = sessionVideo(session);
        session.controlsOpen = true;
        if (video) revealPlayerControls(video);
        var tries = 0;
        (function land() {
            if (playSession !== session) return;
            var play = session.surface.querySelector('.player-controls__play');
            if (play && isShown(play) && qualifies(play)) {
                setFocus(play, { silent: true });
                revealPlayerControls(play);
                return;
            }
            if (++tries < 12) setTimeout(land, 50);
        })();
    }

    // Timeline: one Left/Right only explains; a double tap (within half a second) starts choosing a
    // point, each further tap moves it and shows its time, OK jumps there and Back cancels. The
    // remote's rewind / fast-forward keys keep seeking directly.
    var TIMELINE_SELECTOR = 'input.player-controls__slider--timeline';
    var DOUBLE_TAP_MS = 500;
    var scrub = null;       // { slider, video, target }
    var timelineTap = null; // { dir, at }
    var timelineNote = null;
    var timelineNoteTimer = 0;

    function isTimeline(el) {
        return !touchLayout && !!el && el.matches && el.matches(TIMELINE_SELECTOR);
    }

    function clockText(seconds) {
        var s = Math.max(0, Math.round(seconds));
        var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
        var mm = (h ? (m < 10 ? '0' : '') : '') + m;
        return (h ? h + ':' : '') + mm + ':' + (r < 10 ? '0' : '') + r;
    }

    function showTimelineNote(slider, html, hideAfter) {
        var host = document.fullscreenElement || slider.closest(SURFACE_SELECTOR) || document.body;
        if (!timelineNote) {
            timelineNote = document.createElement('div');
            timelineNote.className = 'tv-shell-timeline-note';
            timelineNote.setAttribute('role', 'status');
        }
        if (timelineNote.parentNode !== host) host.appendChild(timelineNote);
        timelineNote.innerHTML = html;
        clearTimeout(timelineNoteTimer);
        if (hideAfter) timelineNoteTimer = setTimeout(hideTimelineNote, hideAfter);
    }

    function hideTimelineNote() {
        clearTimeout(timelineNoteTimer);
        if (timelineNote && timelineNote.parentNode) timelineNote.parentNode.removeChild(timelineNote);
    }

    function scrubNote() {
        var duration = scrub.video.duration;
        var total = isFinite(duration) && duration > 0 ? ' / ' + clockText(duration) : '';
        showTimelineNote(scrub.slider, '<strong>' + (scrub.target >= scrub.from ? '⏩ ' : '⏪ ') + clockText(scrub.target) + total +
            '</strong>' + playbackText('jump'), 0);
    }

    function timelineKey(slider, dir) {
        var surface = slider.closest(SURFACE_SELECTOR);
        var video = surface && surface.querySelector('video');
        if (!video) return;
        var sign = dir === 'right' ? 1 : -1;
        var duration = isFinite(video.duration) && video.duration > 0 ? video.duration : null;
        var step = duration && duration > 1800 ? 30 : 10;
        var clamp = function (t) { return Math.max(0, duration ? Math.min(duration - 1, t) : t); };
        if (scrub) {
            scrub.target = clamp(scrub.target + sign * step);
            scrubNote();
            return;
        }
        var now = performance.now();
        if (timelineTap && timelineTap.dir === dir && now - timelineTap.at <= DOUBLE_TAP_MS) {
            timelineTap = null;
            scrub = { slider: slider, video: video, from: video.currentTime, target: clamp(video.currentTime + sign * step) };
            scrubNote();
            return;
        }
        timelineTap = { dir: dir, at: now };
        showTimelineNote(slider, playbackText(dir === 'right' ? 'forward' : 'rewind'), 1600);
    }

    /** OK (`commit`) jumps to the chosen point; anything else leaves the position as it was. */
    function endScrub(commit) {
        var chosen = scrub;
        scrub = null;
        timelineTap = null;
        hideTimelineNote();
        if (!commit || !chosen) return;
        var engine = chosen.video.closest('.video-js');
        if (engine && engine.player && typeof engine.player.currentTime === 'function') engine.player.currentTime(chosen.target);
        else chosen.video.currentTime = chosen.target;
    }

    /** An inline player on a details page (a movie or an episode): Back closes it and returns to what started it. */
    function closeInlinePlayer(fromFullscreen, startedBy) {
        if (document.fullscreenElement && !fromFullscreen) return false;
        var shell = document.querySelector('app-portal-inline-player .player-shell');
        if (!shell || !isVisible(shell)) return false;
        var buttons = shell.querySelectorAll('.player-shell__actions button');
        for (var i = 0; i < buttons.length; i++) {
            var icon = buttons[i].querySelector('mat-icon');
            if (!icon || icon.textContent.trim() !== 'close') continue;
            var opener = startedBy || (lastActivated && lastActivated.path === location.pathname ? lastActivated : null);
            buttons[i].click();
            settle(function () {
                // The player leaves the page on the next render; the episode is reachable after it.
                var still = document.querySelector('app-portal-inline-player .player-shell');
                if (still && isVisible(still)) return false;
                if (!opener) return true;
                if (opener.el && opener.el.isConnected && isShown(opener.el)) {
                    setFocus(opener.el);
                    return true;
                }
                return returnTo(opener, false);
            });
            return true;
        }
        return false;
    }

    var refocusTimer = null;
    function scheduleRefocus() {
        if (touchLayout) return;
        if (refocusTimer) clearTimeout(refocusTimer);
        refocusTimer = setTimeout(function () {
            refocusTimer = null;
            if (settling) return; // a page is opening or being returned to: it places the focus
            var active = document.activeElement;
            if (!active || active === document.body || !active.isConnected || !isVisible(active)) {
                var scope = navigationScope();
                var picture = scope === document.fullscreenElement && scope.querySelector('video');
                // A tap releases button focus. Recover on the picture so the dock can still hide.
                if (picture && isVisible(picture) && ensureFocusable(picture)) setFocus(picture, { silent: true });
                else focusFirst(scope);
            } else if (!active.classList.contains(FOCUS_CLASS)) {
                paintFocus(active);
                lastRect = rectOf(active);
            }
        }, 350);
    }

    function installFocusMirror() {
        // Keep the ring on whatever the app focuses itself (dialog autofocus...).
        document.addEventListener('focusin', function (e) {
            var t = e.target;
            if (!t || t === document.body || t.nodeType !== 1) return;
            var previous = document.querySelectorAll('.' + FOCUS_CLASS);
            for (var i = 0; i < previous.length; i++) if (previous[i] !== t) previous[i].classList.remove(FOCUS_CLASS);
            paintFocus(t);
            lastRect = rectOf(t);
            if (zoneOf(t, document.querySelector(RAIL_SELECTOR), document.querySelector(HEADER_SELECTOR)) === 'content') {
                lastContentFocus = { el: t, path: location.pathname };
                noteCategoryItem(t);
            }
        }, true);
        // When the focused element disappears (virtual scroll recycling, route
        // change), re-establish focus near the previous position.
        var observer = new MutationObserver(function () {
            var active = document.activeElement;
            if (!active || active === document.body) scheduleRefocus();
        });
        observer.observe(document.documentElement, { childList: true, subtree: true });
    }

    // ------------------------------------------------------------- init
    function init() {
        if (isAndroid) document.documentElement.classList.add('android-tv-shell');
        installNetworkTracking();
        installClipboardHook();
        installHistoryTracking();
        if (!touchLayout) installTvNavigation();
        watchReadiness();
    }

    function installTvNavigation() {
        document.documentElement.classList.add('tv-shell');
        document.body.classList.add('tv-shell');
        installStyle();
        installFocusMirror();
        document.addEventListener('keydown', onKeyDown, true);
        window.addEventListener(CHANNEL_INFO_EVENT, onChannelInfo);
        window.addEventListener(LIVE_RECONNECT_EVENT, onLiveReconnect);
        // Media3's Up/Down reach the page the same way.
        window.addEventListener(CHANNEL_STEP_EVENT, function (event) {
            if (!(event.detail && event.detail.probe)) channelMoved = true;
        }, true);
        // Keyups arrive in queue order: a keydown after one is a new press, however late it runs.
        document.addEventListener('keyup', function (e) {
            if (DIR[e.key]) heldArrow = null;
        }, true);
        window.addEventListener('blur', function () {
            heldArrow = null;
        });
        // Initial focus once Angular has rendered something.
        var attempts = 0;
        var timer = setInterval(function () {
            attempts += 1;
            var active = document.activeElement;
            if ((active && active !== document.body) || focusFirst() || attempts > 60) clearInterval(timer);
        }, 250);
    }

    function watchReadiness() {
        log('ready (' + (isAndroid ? 'android' : 'browser emulation: F9=Back F10=Menu F8=Play/Pause F7=External') + ')');
        // Report ready only once Angular has rendered (main.ts removes
        // #initial-splash after the first paint). A bundle this engine cannot
        // parse never gets there, so the shell's watchdog shows the diagnostics
        // instead of this call hiding the splash. No cap: the shell is the cap.
        var readyTimer = setInterval(function () {
            var root = document.querySelector('app-root');
            var rendered = !document.getElementById('initial-splash') && (!root || root.childElementCount > 0);
            if (!rendered) return;
            clearInterval(readyTimer);
            native('onReady', location.href);
            // The shell kept the screen on through the splash and stops at onReady: a player
            // that started before (a restored route) says so right after.
            keepScreenOn = anyMediaPlaying();
            if (keepScreenOn) native('setKeepScreenOn', true);
        }, 250);
    }

    window.__tvShell = api;
    if (document.body) init();
    else document.addEventListener('DOMContentLoaded', init);
})();
