import { TestBed } from '@angular/core/testing';
import { ControlsChromeInteractions } from './controls-chrome-interactions';
import type { ControlsSurface } from './controls-surface';
import type { ControlsVisibility } from './controls-visibility';
import {
    TV_REMOTE_CONTROLS,
    TV_REMOTE_HIDE_CONTROLS_DELAY_MS,
    injectControlsVisibility,
} from './tv-remote-controls';

/** The controls as the player builds them: auto-hide plus the chrome's pin rules. */
function build(remote: boolean) {
    TestBed.configureTestingModule({
        providers: remote ? [{ provide: TV_REMOTE_CONTROLS, useValue: true }] : [],
    });
    const holder: { chrome?: ControlsChromeInteractions } = {};
    const visibility: ControlsVisibility = TestBed.runInInjectionContext(() =>
        injectControlsVisibility(() => !holder.chrome?.engaged)
    );
    const chrome = new ControlsChromeInteractions({
        surface: { isEmulatedHover: () => false } as unknown as ControlsSurface,
        visibility,
        reveal: (options) => visibility.reveal(options),
    });
    holder.chrome = chrome;
    return { visibility, chrome };
}

describe('TV remote controls', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('with a remote, a key on a control does not pin the controls: they hide 4 s later', () => {
        const { visibility, chrome } = build(true);

        chrome.onKeyDown();
        expect(visibility.visible()).toBe(true);
        expect(chrome.engaged).toBe(false);

        jest.advanceTimersByTime(TV_REMOTE_HIDE_CONTROLS_DELAY_MS - 1);
        expect(visibility.visible()).toBe(true);
        jest.advanceTimersByTime(1);
        expect(visibility.visible()).toBe(false);
    });

    it('with a remote, each key restarts the 4 s', () => {
        const { visibility, chrome } = build(true);

        chrome.onKeyDown();
        jest.advanceTimersByTime(3000);
        chrome.onKeyDown();
        jest.advanceTimersByTime(3000);
        expect(visibility.visible()).toBe(true);
        jest.advanceTimersByTime(1000);
        expect(visibility.visible()).toBe(false);
    });

    it('with a remote, its synthetic pointer moves do not pin them either', () => {
        const { visibility, chrome } = build(true);

        chrome.onPointerMove(new Event('pointermove'));
        jest.advanceTimersByTime(TV_REMOTE_HIDE_CONTROLS_DELAY_MS);
        expect(visibility.visible()).toBe(false);
    });

    it('elsewhere a keyboard key pins the controls open, as before', () => {
        const { visibility, chrome } = build(false);

        chrome.onKeyDown();
        jest.advanceTimersByTime(60_000);
        expect(chrome.engaged).toBe(true);
        expect(visibility.visible()).toBe(true);
    });
});
