import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SettingsStore } from '@iptvnator/services';
import {
    copySplashSceneForNextStart,
    rememberSplashScene,
    SPLASH_SCENE_STORAGE_KEY,
} from './app-splash-scene';

/** Runs the head script as the page does, before the app. */
function runHeadScript(): string | undefined {
    delete document.documentElement.dataset['splash'];
    delete document.documentElement.dataset['sl'];
    // Jest runs from the workspace root (see accent-text-usage.spec.ts).
    const code = readFileSync(
        join(process.cwd(), 'apps/web/src/assets/splash-scene.js'),
        'utf8'
    );
    new Function(code)();
    return document.documentElement.dataset['splash'];
}

describe('start screen scene copy', () => {
    afterEach(() => {
        jest.restoreAllMocks();
        localStorage.removeItem(SPLASH_SCENE_STORAGE_KEY);
        delete document.documentElement.dataset['splash'];
    });

    it('marks the page for Day after Day was chosen', () => {
        rememberSplashScene('day');
        expect(localStorage.getItem(SPLASH_SCENE_STORAGE_KEY)).toBe('day');
        expect(runHeadScript()).toBe('day');
    });

    it('leaves Night, the default, after Night was chosen', () => {
        rememberSplashScene('night');
        expect(localStorage.getItem(SPLASH_SCENE_STORAGE_KEY)).toBe('night');
        expect(runHeadScript()).toBeUndefined();
    });

    it('shows Night on a first start and for an unknown copy', () => {
        expect(runHeadScript()).toBeUndefined();
        localStorage.setItem(SPLASH_SCENE_STORAGE_KEY, 'noon');
        expect(runHeadScript()).toBeUndefined();
    });

    it('copies Night for a missing setting', () => {
        rememberSplashScene(undefined);
        expect(localStorage.getItem(SPLASH_SCENE_STORAGE_KEY)).toBe('night');
    });

    it('does not throw when the copy cannot be written', () => {
        jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new Error('Quota exceeded');
        });
        expect(() => rememberSplashScene('day')).not.toThrow();
    });

    it('head script: shows Night when reading storage throws', () => {
        localStorage.setItem(SPLASH_SCENE_STORAGE_KEY, 'day');
        // Blocked storage throws on the property itself (a SecurityError).
        const read = jest
            .spyOn(window, 'localStorage', 'get')
            .mockImplementation(() => {
                throw new Error('Storage disabled');
            });
        expect(() => runHeadScript()).not.toThrow();
        expect(read).toHaveBeenCalled();
        expect(document.documentElement.dataset['splash']).toBeUndefined();
    });
});

describe('start screen language (head script)', () => {
    const LANGUAGE_COPY = 'iptvnator:preferred-language';
    const language = () => document.documentElement.dataset['sl'];
    const device = (lang: string) =>
        jest.spyOn(window.navigator, 'language', 'get').mockReturnValue(lang);

    afterEach(() => {
        jest.restoreAllMocks();
        localStorage.removeItem(LANGUAGE_COPY);
        delete document.documentElement.dataset['sl'];
    });

    it('uses the language chosen in the app', () => {
        device('en-US');
        localStorage.setItem(LANGUAGE_COPY, 'es');
        runHeadScript();
        expect(language()).toBe('es');
    });

    it('chosen English wins over a Spanish device', () => {
        device('es-ES');
        localStorage.setItem(LANGUAGE_COPY, 'en');
        runHeadScript();
        expect(language()).toBeUndefined();
    });

    it('without a copy it is English, like the app, whatever the device', () => {
        device('es-MX');
        runHeadScript();
        expect(language()).toBeUndefined();
    });

    it('other app languages show English on purpose', () => {
        device('es-ES');
        localStorage.setItem(LANGUAGE_COPY, 'pt-BR');
        runHeadScript();
        expect(language()).toBeUndefined();
    });
});

describe('start screen scene copy, kept in step with the setting', () => {
    function setup() {
        const store = {
            settingsLoaded: signal(false),
            storageFailure: signal<'load' | 'save' | null>(null),
            splashScene: signal<'day' | 'night'>('night'),
        };
        TestBed.configureTestingModule({
            providers: [{ provide: SettingsStore, useValue: store }],
        });
        TestBed.runInInjectionContext(() => copySplashSceneForNextStart());
        TestBed.tick();
        return store;
    }

    beforeEach(() => localStorage.setItem(SPLASH_SCENE_STORAGE_KEY, 'day'));
    afterEach(() => {
        localStorage.removeItem(SPLASH_SCENE_STORAGE_KEY);
        TestBed.resetTestingModule();
    });

    it('does not copy the default before the settings load', () => {
        setup();
        expect(localStorage.getItem(SPLASH_SCENE_STORAGE_KEY)).toBe('day');
    });

    it('copies the loaded choice, then every change', () => {
        const store = setup();
        store.splashScene.set('day');
        store.settingsLoaded.set(true);
        TestBed.tick();
        expect(localStorage.getItem(SPLASH_SCENE_STORAGE_KEY)).toBe('day');
        store.splashScene.set('night');
        TestBed.tick();
        expect(localStorage.getItem(SPLASH_SCENE_STORAGE_KEY)).toBe('night');
    });

    it('keeps the copy after a failed load (the store holds defaults)', () => {
        const store = setup();
        store.storageFailure.set('load');
        store.settingsLoaded.set(true);
        TestBed.tick();
        expect(localStorage.getItem(SPLASH_SCENE_STORAGE_KEY)).toBe('day');
    });

    it('does not copy a change made while a save failure is reported', () => {
        const store = setup();
        store.splashScene.set('day');
        store.settingsLoaded.set(true);
        TestBed.tick();
        store.storageFailure.set('save');
        TestBed.tick();
        store.splashScene.set('night');
        TestBed.tick();
        expect(localStorage.getItem(SPLASH_SCENE_STORAGE_KEY)).toBe('day');
    });
});
