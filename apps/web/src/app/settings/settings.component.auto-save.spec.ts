import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { EpgSourceReconciliationError } from '@iptvnator/services';
import { LazySnackBar } from '@iptvnator/services/lazy-snack-bar';
import { DialogService } from '@iptvnator/ui/components';
import { Theme, VideoPlayer } from '@iptvnator/shared/interfaces';
import { SettingsStore } from '../services/settings-store.service';
import { SETTINGS_AUTO_SAVE, SettingsAutoSave } from './settings-auto-save';
import { SettingsComponent } from './settings.component';
import {
    configureSettingsComponentTestBed,
    createElectronStub,
    createEpgBridgeStub,
    LazySnackBarStub,
    MockSettingsStore,
    setSettingsSection,
    stubSettingsSideEffects,
} from './test-stubs/settings-test-harness.stub';

const GUIDE = 'https://guide.example.com/guide.xml';
const OTHER_GUIDE = 'https://other.example.com/guide.xml';

/** Lets the scheduled save and its awaited store write run. */
async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setTimeout(resolve));
    }
}

/**
 * Settings save themselves: a choice (switch, select, theme) is written the
 * moment it is made, a typed value once the field is left or Enter is
 * pressed, and only when it is valid. Each write carries only what changed,
 * so a setting changed elsewhere meanwhile keeps its newer value.
 */
describe('SettingsComponent saves settings by itself', () => {
    let component: SettingsComponent;
    let fixture: ComponentFixture<SettingsComponent>;
    let settingsStore: MockSettingsStore;
    let snackBar: LazySnackBarStub;
    const originalElectron = window.electron;

    beforeEach(waitForAsync(() => {
        configureSettingsComponentTestBed(createEpgBridgeStub());
        TestBed.overrideProvider(SETTINGS_AUTO_SAVE, { useValue: true });
    }));

    beforeEach(async () => {
        window.electron = createElectronStub();
        fixture = TestBed.createComponent(SettingsComponent);
        settingsStore = TestBed.inject(
            SettingsStore
        ) as unknown as MockSettingsStore;
        settingsStore._setSettings({ epgUrl: [GUIDE] });
        snackBar = TestBed.inject(LazySnackBar) as unknown as LazySnackBarStub;
        component = fixture.componentInstance;
        stubSettingsSideEffects(component);
        fixture.detectChanges();
        await fixture.whenStable();
        await settle();
        settingsStore.updateSettings.mockClear();
    });

    afterEach(() => {
        window.electron = originalElectron;
    });

    function form(): HTMLFormElement {
        return fixture.nativeElement.querySelector('form');
    }

    function leaveField(): void {
        form().dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    }

    function pressEnter(): void {
        form().dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
        );
    }

    function patches(): Record<string, unknown>[] {
        return settingsStore.updateSettings.mock.calls.map(([patch]) => patch);
    }

    it('writes a switch the moment it changes, and only that switch', async () => {
        component.settingsForm.controls.showCaptions.setValue(true);
        await settle();

        expect(patches()).toEqual([{ showCaptions: true }]);
        expect(settingsStore.getSettings().showCaptions).toBe(true);
        expect(component.settingsForm.pristine).toBe(true);
    });

    it('writes a chosen theme without Save', async () => {
        component.form.selectTheme(Theme.DarkTheme);
        await settle();

        expect(patches()).toEqual([{ theme: Theme.DarkTheme }]);
    });

    it('waits until a typed field is left before writing it', async () => {
        component.settingsForm.controls.mpvPlayerPath.setValue('/opt/mp');
        component.settingsForm.controls.mpvPlayerPath.setValue('/opt/mpv');
        await settle();
        expect(settingsStore.updateSettings).not.toHaveBeenCalled();

        leaveField();
        await settle();

        expect(patches()).toEqual([{ mpvPlayerPath: '/opt/mpv' }]);
    });

    it('writes a typed field on Enter', async () => {
        component.settingsForm.controls.vlcPlayerPath.setValue('/opt/vlc');
        pressEnter();
        await settle();

        expect(patches()).toEqual([{ vlcPlayerPath: '/opt/vlc' }]);
    });

    it('treats Enter in a text area as a new line, not as done', async () => {
        component.settingsForm.controls.mpvPlayerArguments.setValue('--fs');
        const textArea = document.createElement('textarea');
        form().appendChild(textArea);
        textArea.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
        );
        await settle();

        expect(settingsStore.updateSettings).not.toHaveBeenCalled();
        textArea.remove();
    });

    it('never writes an invalid typed value', async () => {
        component.settingsForm.controls.remoteControlPort.setValue(0);
        leaveField();
        await settle();

        expect(settingsStore.updateSettings).not.toHaveBeenCalled();
        expect(settingsStore.getSettings().remoteControlPort).not.toBe(0);
    });

    it('keeps a half-typed field out of a switch’s write', async () => {
        component.settingsForm.controls.mpvPlayerPath.setValue('/opt/half');
        component.settingsForm.controls.seriesAutoplay.setValue(false);
        await settle();

        expect(patches()).toEqual([{ seriesAutoplay: false }]);
        expect(component.settingsForm.controls.mpvPlayerPath.value).toBe(
            '/opt/half'
        );
        expect(settingsStore.getSettings().mpvPlayerPath).not.toBe('/opt/half');
    });

    it('keeps a setting changed elsewhere while the page is open', async () => {
        // The command palette switches the player while settings are open.
        settingsStore._setSettings({ player: VideoPlayer.Html5Player });
        component.settingsForm.controls.showCaptions.setValue(true);
        await settle();

        expect(patches()).toEqual([{ showCaptions: true }]);
        expect(settingsStore.getSettings().player).toBe(
            VideoPlayer.Html5Player
        );
    });

    it('marks the form saved only once the write has landed', async () => {
        let finish!: () => void;
        settingsStore.applyNextUpdateThen(
            () => new Promise<void>((resolve) => (finish = resolve))
        );
        const saved = () =>
            form().getAttribute('data-settings-saved') === 'true';
        expect(saved()).toBe(true);

        component.settingsForm.controls.showCaptions.setValue(true);
        await settle();
        fixture.detectChanges();
        expect(saved()).toBe(false);

        finish();
        await settle();
        fixture.detectChanges();
        expect(saved()).toBe(true);
    });

    it('says nothing when a save succeeds', async () => {
        component.settingsForm.controls.showCaptions.setValue(true);
        await settle();

        expect(snackBar.open).not.toHaveBeenCalled();
    });

    it('reports a failed write and writes it again with the next change', async () => {
        settingsStore.updateSettings.mockRejectedValueOnce(
            new Error('storage unavailable')
        );
        component.settingsForm.controls.showCaptions.setValue(true);
        await settle();

        expect(snackBar.open).toHaveBeenCalledWith(
            'SETTINGS.SETTINGS_SAVE_FAILED',
            'CLOSE',
            expect.objectContaining({ politeness: 'assertive' })
        );
        expect(component.settingsForm.controls.showCaptions.value).toBe(true);

        component.settingsForm.controls.seriesAutoplay.setValue(false);
        await settle();

        expect(patches()[1]).toEqual({
            showCaptions: true,
            seriesAutoplay: false,
        });
    });

    it('writes a change back to the saved value after a failed write', async () => {
        // The failed write still patches the in-memory store.
        settingsStore.updateSettings.mockImplementationOnce(
            async (patch: Record<string, unknown>) => {
                settingsStore._setSettings(patch);
                throw new Error('storage unavailable');
            }
        );
        const captions = component.settingsForm.controls.showCaptions;
        const saved = captions.value;
        captions.setValue(!saved);
        await settle();
        fixture.detectChanges();
        expect(form().getAttribute('data-settings-saved')).toBe('false');

        captions.setValue(saved);
        await settle();
        fixture.detectChanges();

        expect(patches()).toEqual([
            { showCaptions: !saved },
            { showCaptions: saved },
        ]);
        expect(settingsStore.getSettings().showCaptions).toBe(saved);
        expect(form().getAttribute('data-settings-saved')).toBe('true');
    });

    it('retries a failed guide cleanup when the next write is a switch', async () => {
        settingsStore.applyNextUpdateThen(() =>
            Promise.reject(new EpgSourceReconciliationError())
        );
        component.form.removeEpgSource(0);
        leaveField();
        await settle();

        component.settingsForm.controls.showCaptions.setValue(true);
        await settle();

        expect(settingsStore.updateSettings).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({ retryEpgCleanup: true }),
            expect.anything()
        );
    });

    it('writes the guide offset after a +/- step (the focus stays on the button)', async () => {
        setSettingsSection('epg');
        fixture.detectChanges();
        await settle();
        fixture.detectChanges();
        const plus = fixture.nativeElement.querySelector(
            '[aria-label^="SETTINGS.EPG_OFFSET_STEP_UP"]'
        ) as HTMLButtonElement | null;
        expect(plus).not.toBeNull();

        plus?.click();
        await settle();

        expect(patches()).toEqual([
            expect.objectContaining({ epgOffsetMinutes: expect.any(Number) }),
        ]);
    });

    it('writes a typed value when settings close with the focus still in it', async () => {
        component.settingsForm.controls.mpvPlayerPath.setValue('/opt/mpv');
        await settle();
        expect(settingsStore.updateSettings).not.toHaveBeenCalled();

        fixture.destroy();
        await settle();

        expect(patches()).toEqual([{ mpvPlayerPath: '/opt/mpv' }]);
    });

    it('starts writing a typed value when the window closes or reloads, asking nothing', async () => {
        component.settingsForm.controls.mpvPlayerPath.setValue('/opt/mpv');
        await settle();
        const unload = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(unload);
        window.dispatchEvent(new Event('pagehide'));
        await settle();

        expect(unload.defaultPrevented).toBe(false);
        expect(patches()).toEqual([{ mpvPlayerPath: '/opt/mpv' }]);
    });

    it('does not start saving when settings closed while loading', () => {
        // A settings page that has not finished loading: start() not run yet.
        const closed = TestBed.createComponent(SettingsComponent);
        const autoSave = closed.debugElement.injector.get(SettingsAutoSave);
        const write = jest.fn(() => Promise.resolve());
        closed.destroy();

        expect(() => autoSave.start(write)).not.toThrow();
    });

    it('writes one at a time: what changes meanwhile goes in one write after', async () => {
        let finish!: () => void;
        settingsStore.applyNextUpdateThen(
            () => new Promise<void>((resolve) => (finish = resolve))
        );
        component.settingsForm.controls.showCaptions.setValue(true);
        await settle();
        leaveField();
        component.settingsForm.controls.seriesAutoplay.setValue(false);
        leaveField();
        await settle();
        expect(settingsStore.updateSettings).toHaveBeenCalledTimes(1);

        finish();
        await settle();

        expect(patches()).toEqual([
            { showCaptions: true },
            { seriesAutoplay: false },
        ]);
        expect(settingsStore.getSettings().showCaptions).toBe(true);
        expect(settingsStore.getSettings().seriesAutoplay).toBe(false);
        expect(component.settingsForm.pristine).toBe(true);
    });

    it('fetches the guide again only when the EPG sources change', async () => {
        const fetchGuide = jest
            .spyOn(component.epg, 'fetchConfiguredEpg')
            .mockImplementation();
        component.settingsForm.controls.showCaptions.setValue(true);
        await settle();
        expect(fetchGuide).not.toHaveBeenCalled();

        component.form.setEpgUrls([GUIDE, OTHER_GUIDE]);
        leaveField();
        await settle();

        expect(fetchGuide).toHaveBeenCalledTimes(1);
    });

    it('retries a failed guide cleanup when a field is left again', async () => {
        // As in the app: the list is stored, then the guide cleanup fails.
        settingsStore.applyNextUpdateThen(() =>
            Promise.reject(new EpgSourceReconciliationError())
        );
        component.form.removeEpgSource(0);
        leaveField();
        await settle();
        expect(snackBar.open).toHaveBeenCalledWith(
            'SETTINGS.EPG_DATA_CLEAR_FAILED',
            'CLOSE',
            expect.anything()
        );
        expect(component.form.epgUrl.dirty).toBe(true);

        leaveField();
        await settle();

        expect(settingsStore.updateSettings).toHaveBeenCalledTimes(2);
        expect(settingsStore.updateSettings).toHaveBeenLastCalledWith(
            expect.anything(),
            expect.objectContaining({ retryEpgCleanup: true }),
            expect.anything()
        );
        expect(component.form.epgUrl.pristine).toBe(true);
    });

    it('saves the other EPG sources while one row is unfinished', async () => {
        component.form.addEpgSource();
        const rows = component.form.epgUrl;
        rows.at(rows.length - 1).setValue('guide.example');
        component.form.setEpgUrls(OTHER_GUIDE);
        leaveField();
        await settle();
        fixture.detectChanges();

        expect(settingsStore.getSettings().epgUrl).toEqual([
            GUIDE,
            OTHER_GUIDE,
        ]);
        // Only that row waits: it stays on screen, and nothing else is
        // left unsaved because of it.
        expect(rows.value).toEqual([GUIDE, 'guide.example', OTHER_GUIDE]);
        expect(form().getAttribute('data-settings-saved')).toBe('true');
    });

    it('an unfinished EPG row alone writes nothing', async () => {
        component.form.addEpgSource();
        component.form.epgUrl.at(1).setValue('guide.example');
        leaveField();
        await settle();

        expect(settingsStore.updateSettings).not.toHaveBeenCalled();
    });

    it('removes a row never saved without asking (it has no guide)', async () => {
        const dialog = TestBed.inject(DialogService);
        // Adds a row next to the saved GUIDE.
        component.form.setEpgUrls(OTHER_GUIDE);
        const unsaved = (component.form.epgUrl.value as string[]).indexOf(
            OTHER_GUIDE
        );

        component.epg.confirmRemoveSource(unsaved);
        await settle();

        expect(dialog.openConfirmDialog).not.toHaveBeenCalled();
        expect(component.form.epgUrls).toEqual([GUIDE]);
        expect(settingsStore.getSettings().epgUrl).toEqual([GUIDE]);
    });

    it('asks before removing an EPG source, then writes the removal', async () => {
        const dialog = TestBed.inject(DialogService);
        let confirm: (() => void | Promise<void>) | undefined;
        (dialog.openConfirmDialog as jest.Mock).mockImplementation(
            ({ onConfirm }: { onConfirm: () => void | Promise<void> }) => {
                confirm = onConfirm;
            }
        );

        component.epg.confirmRemoveSource(0);
        await settle();
        expect(dialog.openConfirmDialog).toHaveBeenCalledTimes(1);
        expect(component.form.epgUrls).toEqual([GUIDE]);
        expect(settingsStore.updateSettings).not.toHaveBeenCalled();

        await confirm?.();
        await settle();

        expect(component.form.epgUrls).toEqual([]);
        expect(settingsStore.getSettings().epgUrl).toEqual([]);
    });
});
