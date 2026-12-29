import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

const script = readFileSync(
    new URL(
        '../android/app/src/main/assets/tvshell/splash-signal.js',
        import.meta.url
    ),
    'utf8'
);

/**
 * A page with the start screen: the scene image and the fonts finish only
 * when the test says so, and every message to the bridge is recorded.
 */
function page({
    bridge = true,
    splash = true,
    fonts = true,
    decode = true,
    loading = false,
} = {}) {
    const sent = [];
    const images = [];
    const fontLoads = [];
    let ready = null;
    // `removed`: main.ts took the start screen away (getElementById no longer finds it).
    const el = { removed: false };
    const document = {
        readyState: loading ? 'loading' : 'interactive',
        getElementById: (id) =>
            splash && id === 'initial-splash' && !el.removed ? el : null,
        addEventListener: (name, callback) => {
            if (name === 'DOMContentLoaded') ready = callback;
        },
    };
    if (fonts) {
        document.fonts = {
            load: (font) =>
                new Promise((resolve, reject) =>
                    fontLoads.push({ font, resolve, reject })
                ),
        };
    }
    class Image {
        constructor() {
            images.push(this);
        }
        decode() {
            return new Promise((resolve, reject) => {
                this.resolveDecode = resolve;
                this.rejectDecode = reject;
            });
        }
    }
    if (!decode) delete Image.prototype.decode;
    const window = {
        getComputedStyle: () => ({
            backgroundImage:
                'url("http://127.0.0.1:43340/assets/splash/splash-night.svg#s")',
        }),
    };
    // `api.bridgeFails`: set by a test to make the bridge throw.
    const api = {};
    if (bridge)
        window.TvShell = {
            postMessage: (m) =>
                api.bridgeFails ? api.bridgeFails() : sent.push(m),
        };
    window.document = document;
    // The repeats wait on this clock, which moves only when the test says so.
    const timers = [];
    const context = createContext({
        window,
        document,
        Image,
        Promise,
        JSON,
        setTimeout: (callback, ms) => timers.push({ callback, ms }),
    });
    runInContext(script, context);
    return Object.assign(api, {
        sent,
        images,
        fontLoads,
        el,
        timers,
        /** Runs the next waiting timer; false when none is left. */
        nextTimer: () => {
            const t = timers.shift();
            if (t) t.callback();
            return Boolean(t);
        },
        domReady: () => ready && ready(),
        runAgain: () => runInContext(script, context),
    });
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function finish(p, { image = 'decode' } = {}) {
    for (const f of p.fontLoads) f.resolve([]);
    await tick();
    const img = p.images[0];
    if (image === 'decode') img.resolveDecode();
    else if (image === 'load') img.onload();
    else img.onerror();
    await tick();
    await tick();
}

test('says the start screen is shown once its scene and fonts are ready', async () => {
    const p = page();
    await tick();
    assert.equal(p.images.length, 1, 'loads the scene the start screen shows');
    assert.equal(
        p.images[0].src,
        'http://127.0.0.1:43340/assets/splash/splash-night.svg#s'
    );
    assert.deepEqual(
        p.fontLoads.map((f) => f.font).sort(),
        ['16px "Press Start 2P"', '16px VT323'],
        'waits for both start screen fonts'
    );
    assert.deepEqual(p.sent, [], 'nothing before they are ready');
    for (const f of p.fontLoads) f.resolve([]);
    await tick();
    assert.deepEqual(p.sent, [], 'fonts alone are not enough');
    p.images[0].resolveDecode();
    await tick();
    await tick();
    assert.deepEqual(p.sent, ['["splashShown"]']);
});

test('repeats it 5 times, 200 ms apart, so Android hears it once it shows the page', async () => {
    const p = page();
    await finish(p);
    assert.equal(p.sent.length, 1, 'first right away');
    assert.equal(p.timers[0].ms, 200);
    while (p.nextTimer());
    assert.equal(p.sent.length, 5, 'then 4 more, and no more after that');
    assert.ok(p.sent.every((m) => m === '["splashShown"]'));
});

test('stops repeating once the start screen is gone', async () => {
    const p = page();
    await finish(p);
    p.nextTimer();
    assert.equal(p.sent.length, 2);
    p.el.removed = true;
    while (p.nextTimer());
    assert.equal(p.sent.length, 2, 'the app is up: nothing more');
});

test('stops repeating if the bridge fails', async () => {
    const p = page();
    let calls = 0;
    p.bridgeFails = () => {
        calls++;
        throw new Error('bridge gone');
    };
    await finish(p);
    while (p.nextTimer());
    assert.equal(calls, 1, 'one try, then nothing');
});

test('runs once, even if the script runs twice', async () => {
    const p = page();
    p.runAgain();
    await tick();
    assert.equal(p.images.length, 1, 'the second run does nothing');
    await finish(p);
    assert.equal(p.sent.length, 1);
    assert.equal(p.timers.length, 1, 'one repeat chain, not two');
});

test('without image decode or document.fonts it waits for the image load', async () => {
    const p = page({ decode: false, fonts: false });
    await tick();
    assert.deepEqual(p.sent, []);
    p.images[0].onload();
    await tick();
    await tick();
    assert.deepEqual(p.sent, ['["splashShown"]']);
});

test('a scene that fails to load sends nothing: «Cargando» stays', async () => {
    const p = page({ decode: false });
    await finish(p, { image: 'error' });
    assert.deepEqual(p.sent, []);
});

test('a font that fails sends nothing', async () => {
    const p = page();
    await tick();
    for (const f of p.fontLoads) f.reject(new Error('no font'));
    p.images[0].resolveDecode();
    await tick();
    await tick();
    assert.deepEqual(p.sent, []);
});

test('the start screen already gone (app ready): nothing to say', async () => {
    const p = page();
    p.el.removed = true;
    await finish(p);
    assert.deepEqual(p.sent, []);
});

test('no start screen or no bridge: nothing, and no error', async () => {
    assert.doesNotThrow(() => page({ splash: false }));
    assert.doesNotThrow(() => page({ bridge: false }));
    const p = page({ bridge: false });
    assert.equal(p.images.length, 0);
});

test('injected at document start (hosted page): waits for the page to be parsed', async () => {
    const p = page({ loading: true });
    await tick();
    assert.equal(p.images.length, 0, 'the start screen is not there yet');
    p.domReady();
    await finish(p);
    assert.deepEqual(p.sent, ['["splashShown"]']);
});
