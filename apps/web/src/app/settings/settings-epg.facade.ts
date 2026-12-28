import { EpgPreferencesService } from '@iptvnator/services';
import { inject, Injectable, signal } from '@angular/core';
import {
    EpgRuntimeBridgeService,
    EpgService,
} from '@iptvnator/epg/data-access';
import { DialogService } from '@iptvnator/ui/components';
import { TranslateService } from '@ngx-translate/core';
import { SettingsStore } from '../services/settings-store.service';
import { SettingsAutoSave } from './settings-auto-save';
import { SettingsFormFacade } from './settings-form.facade';
import { SettingsSnackbarService } from './settings-snackbar.service';

/**
 * EPG maintenance actions offered by the settings page: force refreshes and
 * the destructive "clear all EPG data" flow.
 */
@Injectable()
export class SettingsEpgFacade {
    private readonly autoSave = inject(SettingsAutoSave);
    private readonly dialogService = inject(DialogService);
    private readonly epgBridge = inject(EpgRuntimeBridgeService);
    private readonly epgService = inject(EpgService);
    private readonly epgPreferences = inject(EpgPreferencesService);
    private readonly formFacade = inject(SettingsFormFacade);
    private readonly settingsSnackbar = inject(SettingsSnackbarService);
    private readonly settingsStore = inject(SettingsStore);
    private readonly translate = inject(TranslateService);

    readonly isClearing = signal(false);

    get supportsFilePicker(): boolean {
        return this.epgBridge.supportsFilePicker;
    }

    /**
     * Native picker for a local XMLTV file. The chosen absolute path becomes
     * the value of row `index`; a cancelled dialog leaves the row untouched.
     */
    async browse(index: number): Promise<void> {
        const control = this.formFacade.epgUrl.at(index);
        if (!control || !this.epgBridge.supportsFilePicker) {
            return;
        }
        const filePath = await this.epgBridge.pickEpgFile();
        if (!filePath || !this.formFacade.epgUrl.controls.includes(control)) {
            return;
        }
        control.setValue(filePath);
        control.markAsDirty();
        control.markAsTouched();
        this.formFacade.form.markAsDirty();
        // Picked, not typed: written like a finished field.
        this.autoSave.commitTyped();
    }

    /**
     * Removing a saved source also deletes the guide downloaded from it, and
     * settings save themselves: ask first, then write the removal. A row
     * never saved (empty or still being typed) has no guide and just goes.
     */
    confirmRemoveSource(index: number): void {
        const control = this.formFacade.epgUrl.at(index);
        if (!control) return;
        const url = String(control.value ?? '').trim();
        const saved = (this.settingsStore.getSettings().epgUrl ?? []).some(
            (stored) => stored?.trim() === url
        );
        if (!url || !saved) {
            this.formFacade.removeEpgSource(index);
            this.autoSave.commitTyped();
            return;
        }
        this.dialogService.openConfirmDialog({
            title: this.translate.instant('SETTINGS.REMOVE_EPG_SOURCE'),
            // Which source: rows can look alike in a long list.
            subtitle: url,
            message: this.translate.instant(
                'SETTINGS.REMOVE_EPG_SOURCE_MESSAGE'
            ),
            confirmLabel: this.translate.instant('SETTINGS.REMOVE_EPG_SOURCE'),
            tone: 'destructive',
            onConfirm: () => {
                // The list may have changed (or been rebuilt by a save)
                // while the dialog was open: find the row again.
                const rows = this.formFacade.epgUrl.controls;
                let current = rows.indexOf(control);
                if (current === -1) {
                    current = rows.findIndex(
                        (row) => String(row.value ?? '').trim() === url
                    );
                }
                if (current === -1) return;
                this.formFacade.removeEpgSource(current);
                this.autoSave.commitTyped();
            },
        });
    }

    /**
     * Force-fetch EPG for a single URL, bypassing the 12-hour freshness check.
     * The plain fetchEpg would short-circuit on fresh data and click the
     * refresh button would be a no-op — that's exactly not what the user
     * intends when clicking "Refresh".
     */
    refresh(url: string): void {
        if (
            !this.epgPreferences.enabled() ||
            !this.epgBridge.supportsDataManagement ||
            !url
        ) {
            return;
        }
        void this.epgBridge.forceFetchEpg(
            url,
            this.settingsStore.getTrustOptions()
        );
    }

    /**
     * Force-fetch every configured EPG URL sequentially. Empty fields are
     * skipped. Each URL flows through the normal progress panel so the user
     * gets visible per-URL feedback.
     */
    refreshAll(): void {
        if (
            !this.epgPreferences.enabled() ||
            !this.epgBridge.supportsDataManagement
        )
            return;
        const options = this.settingsStore.getTrustOptions();
        this.formFacade.epgUrls.forEach(
            (url) => void this.epgBridge.forceFetchEpg(url, options)
        );
    }

    /**
     * Clears all EPG data from database and immediately re-fetches every
     * configured URL so the user isn't left staring at an empty state.
     * Tracks progress with `isClearing` so the UI can show a spinner
     * and block double-clicks, and surfaces failures via a dedicated snackbar.
     */
    clear(): void {
        this.dialogService.openConfirmDialog({
            title: this.translate.instant('SETTINGS.CLEAR_EPG_DIALOG.TITLE'),
            subtitle: this.translate.instant('DIALOGS.CLEAR_EPG'),
            message: this.translate.instant(
                'SETTINGS.CLEAR_EPG_DIALOG.MESSAGE'
            ),
            confirmLabel: this.translate.instant('SETTINGS.CLEAR_EPG_DATA'),
            tone: 'destructive',
            onConfirm: async (): Promise<void> => {
                if (
                    !this.epgBridge.supportsDataManagement ||
                    this.isClearing()
                ) {
                    return;
                }

                this.isClearing.set(true);
                try {
                    const result = await this.epgBridge.clearEpgData();
                    if (result && result.success === false) {
                        throw new Error('Clear EPG returned success=false');
                    }
                    this.settingsSnackbar.success('SETTINGS.EPG_DATA_CLEARED');
                    this.refreshAll();
                } catch (error) {
                    console.error('Failed to clear EPG data:', error);
                    this.settingsSnackbar.error(
                        'SETTINGS.EPG_DATA_CLEAR_FAILED'
                    );
                } finally {
                    this.isClearing.set(false);
                }
            },
        });
    }

    /**
     * Re-fetches the EPG sources that were just saved so the guide reflects
     * the new configuration without a restart.
     */
    fetchConfiguredEpg(): void {
        if (!this.epgPreferences.enabled() || !this.formFacade.supportsEpg) {
            return;
        }

        const epgUrl = this.formFacade.form.value.epgUrl;

        if (!epgUrl) {
            return;
        }

        const validEpgUrls = (Array.isArray(epgUrl) ? epgUrl : [epgUrl]).filter(
            (url): url is string => typeof url === 'string' && url !== ''
        );

        if (validEpgUrls.length > 0) {
            // Fetch all EPG URLs at once
            this.epgService.fetchEpg(validEpgUrls);
        }
    }
}
