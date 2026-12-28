import { ComponentFixture, TestBed, waitForAsync } from '@angular/core/testing';
import { Router } from '@angular/router';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    ConfirmDialogData,
    DialogService,
} from '@iptvnator/ui/components';
import { SettingsStore } from '../services/settings-store.service';
import { SETTINGS_AUTO_SAVE } from './settings-auto-save';
import { SettingsComponent } from './settings.component';
import {
    configureSettingsComponentTestBed,
    createElectronStub,
    createEpgBridgeStub,
    MockRouter,
    MockSettingsStore,
    setSettingsSection,
    stubSettingsSideEffects,
} from './test-stubs/settings-test-harness.stub';

const GUIDE = 'https://guide.example.com/guide.xml';
const UNFINISHED = 'guide.example';

async function settle(): Promise<void> {
    for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setTimeout(resolve));
    }
}

/**
 * Settings save themselves, so leaving them asks nothing, except about an
 * EPG source row with something typed that is not a source yet: it was
 * never saved, and leaving removes it. A still-empty row just goes.
 */
describe('SettingsComponent leaving settings', () => {
    let component: SettingsComponent;
    let fixture: ComponentFixture<SettingsComponent>;
    let settingsStore: MockSettingsStore;
    let openConfirmDialog: jest.Mock;
    let router: MockRouter;
    const originalElectron = window.electron;

    beforeEach(waitForAsync(() => {
        configureSettingsComponentTestBed(createEpgBridgeStub());
        TestBed.overrideProvider(SETTINGS_AUTO_SAVE, { useValue: true });
    }));

    beforeEach(async () => {
        window.electron = createElectronStub();
        setSettingsSection('epg');
        fixture = TestBed.createComponent(SettingsComponent);
        settingsStore = TestBed.inject(
            SettingsStore
        ) as unknown as MockSettingsStore;
        settingsStore._setSettings({ epgUrl: [GUIDE] });
        router = TestBed.inject(Router) as unknown as MockRouter;
        openConfirmDialog = TestBed.inject(DialogService)
            .openConfirmDialog as jest.Mock;
        openConfirmDialog.mockResolvedValue(true);
        component = fixture.componentInstance;
        stubSettingsSideEffects(component);
        fixture.detectChanges();
        await fixture.whenStable();
        await settle();
        fixture.detectChanges();
    });

    afterEach(() => {
        window.electron = originalElectron;
    });

    function rows(): string[] {
        return component.form.epgUrl.value as string[];
    }

    function typeInNewRow(value: string): void {
        component.form.addEpgSource();
        component.form.epgUrl.at(rows().length - 1).setValue(value);
        fixture.detectChanges();
    }

    function sourceInputs(): NodeListOf<HTMLInputElement> {
        return fixture.nativeElement.querySelectorAll(
            '[data-test-id="epg-source-input"]'
        );
    }

    /** The row is focused a moment after the dialog closes. */
    async function waitForFocus(): Promise<void> {
        await new Promise((resolve) => setTimeout(resolve, 200));
    }

    function lastDialog(): ConfirmDialogData {
        return openConfirmDialog.mock.calls.at(-1)?.[0] as ConfirmDialogData;
    }

    it('leaves without asking when every row is saved', async () => {
        await expect(component.confirmLeave()).resolves.toBe(true);

        expect(openConfirmDialog).not.toHaveBeenCalled();
        expect(rows()).toEqual([GUIDE]);
    });

    it('removes a row still empty without asking', async () => {
        component.form.addEpgSource();

        await expect(component.confirmLeave()).resolves.toBe(true);

        expect(openConfirmDialog).not.toHaveBeenCalled();
        expect(rows()).toEqual([GUIDE]);
    });

    it('asks about an unfinished row, with OK focused and the arrows on', async () => {
        typeInNewRow(UNFINISHED);

        const leaving = component.confirmLeave();
        await settle();

        expect(openConfirmDialog).toHaveBeenCalledTimes(1);
        expect(lastDialog()).toEqual(
            expect.objectContaining({
                title: 'SETTINGS.UNFINISHED_EPG_SOURCE_TITLE',
                subtitle: UNFINISHED,
                message: 'SETTINGS.UNFINISHED_EPG_SOURCE_MESSAGE',
                confirmLabel: 'SETTINGS.UNFINISHED_EPG_SOURCE_CONFIRM',
                initialFocus: 'confirm',
                arrowKeys: true,
            })
        );
        lastDialog().onConfirm();
        await expect(leaving).resolves.toBe(true);
    });

    it('OK removes the unfinished row and leaves; the saved list stays', async () => {
        typeInNewRow(UNFINISHED);
        component.form.addEpgSource();

        const leaving = component.confirmLeave();
        await settle();
        lastDialog().onConfirm();

        await expect(leaving).resolves.toBe(true);
        expect(rows()).toEqual([GUIDE]);
        expect(settingsStore.getSettings().epgUrl).toEqual([GUIDE]);
    });

    it('Cancel stays in settings with the focus on that row', async () => {
        typeInNewRow(UNFINISHED);

        const leaving = component.confirmLeave();
        await settle();
        lastDialog().onDismiss?.();

        await expect(leaving).resolves.toBe(false);
        await waitForFocus();
        expect(rows()).toEqual([GUIDE, UNFINISHED]);
        expect(component.form.epgUrl.at(1).touched).toBe(true);
        expect(router.navigate).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(sourceInputs()[1]);
    });

    it('Cancel from another section brings the guide page back, on that row', async () => {
        typeInNewRow(UNFINISHED);
        setSettingsSection('general');
        fixture.detectChanges();
        expect(sourceInputs()).toHaveLength(0);

        const leaving = component.confirmLeave();
        await settle();
        lastDialog().onDismiss?.();
        await expect(leaving).resolves.toBe(false);
        await settle();

        expect(router.navigate).toHaveBeenCalledWith(
            ['/workspace/settings', 'epg'],
            { replaceUrl: true }
        );
        // What the router would do: the guide page is drawn again.
        setSettingsSection('epg');
        fixture.detectChanges();
        await waitForFocus();
        expect(document.activeElement).toBe(sourceInputs()[1]);
    });

    it('a second exit while the dialog is open shares its answer', async () => {
        typeInNewRow(UNFINISHED);

        const first = component.confirmLeave();
        const second = component.confirmLeave();
        await settle();
        expect(openConfirmDialog).toHaveBeenCalledTimes(1);
        lastDialog().onConfirm();

        await expect(first).resolves.toBe(true);
        await expect(second).resolves.toBe(true);
    });

    it('names every row OK would remove', async () => {
        typeInNewRow(UNFINISHED);
        typeInNewRow('epg.example');

        const leaving = component.confirmLeave();
        await settle();

        expect(lastDialog().subtitle).toBe(`${UNFINISHED}, epg.example`);
        lastDialog().onConfirm();
        await expect(leaving).resolves.toBe(true);
    });

    it('after Cancel, leaving again asks again', async () => {
        typeInNewRow(UNFINISHED);

        const first = component.confirmLeave();
        await settle();
        lastDialog().onDismiss?.();
        await expect(first).resolves.toBe(false);

        const second = component.confirmLeave();
        await settle();
        expect(openConfirmDialog).toHaveBeenCalledTimes(2);
        lastDialog().onConfirm();
        await expect(second).resolves.toBe(true);
    });

    it('OK also removes from storage an old source that is not valid now', async () => {
        // Saved by an older version or restored from a backup.
        settingsStore._setSettings({ epgUrl: [GUIDE, UNFINISHED] });
        await component.form.syncWithStore();
        fixture.detectChanges();
        expect(rows()).toEqual([GUIDE, UNFINISHED]);

        const leaving = component.confirmLeave();
        await settle();
        lastDialog().onConfirm();

        await expect(leaving).resolves.toBe(true);
        expect(rows()).toEqual([GUIDE]);
        expect(settingsStore.getSettings().epgUrl).toEqual([GUIDE]);
    });

    it('the dialog text fits a row never saved and an old saved source', () => {
        const text = (locale: string, key: string): string =>
            JSON.parse(
                readFileSync(
                    join(
                        process.cwd(),
                        'apps/web/src/assets/i18n',
                        `${locale}.json`
                    ),
                    'utf8'
                )
            ).SETTINGS[key];
        const message = (locale: string) =>
            text(locale, 'UNFINISHED_EPG_SOURCE_MESSAGE');

        // The title uses the message's words.
        expect(text('es', 'UNFINISHED_EPG_SOURCE_TITLE')).toBe(
            'Fuente de guía no válida'
        );
        expect(text('en', 'UNFINISHED_EPG_SOURCE_TITLE')).toBe(
            'Invalid guide source'
        );
        expect(message('es')).toBe(
            'Esta fuente de guía no es válida y se va a borrar al salir de Ajustes.'
        );
        expect(message('en')).toBe(
            'This guide source is not valid and will be removed when you leave settings.'
        );
        expect(message('es')).not.toMatch(/guard/);
        expect(message('en')).not.toMatch(/saved/);
    });

    it('stays when the dialog cannot open', async () => {
        openConfirmDialog.mockResolvedValue(false);
        typeInNewRow(UNFINISHED);

        await expect(component.confirmLeave()).resolves.toBe(false);
        expect(rows()).toEqual([GUIDE, UNFINISHED]);
    });
});
