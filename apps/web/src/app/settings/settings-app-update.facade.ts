import { inject, Injectable, signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { DataService, RuntimeCapabilitiesService } from '@iptvnator/services';
import {
    ELECTRON_BRIDGE_APP_UPDATE_STATUSES,
    ElectronBridgeAppUpdateStatus,
} from '@iptvnator/shared/interfaces';
import { AppUpdateInstallService } from '../services/app-update-install.service';
import { AppUpdateReleaseNotesDialogComponent } from './app-update-release-notes-dialog.component';

const APP_UPDATE_STATUS_LOAD_ATTEMPTS = 60;
const APP_UPDATE_STATUS_LOAD_RETRY_DELAY_MS = 250;

/**
 * Owns everything the About section needs to talk about versions: the
 * installed version and the electron-updater status stream. iptvminator
 * never asks GitHub for the latest official release, in any runtime.
 */
@Injectable()
export class SettingsAppUpdateFacade {
    private readonly dataService = inject(DataService);
    private readonly matDialog = inject(MatDialog);
    private readonly runtime = inject(RuntimeCapabilitiesService);
    private readonly installService = inject(AppUpdateInstallService);

    /** Latest updater status, polled once and then pushed by the backend */
    readonly status = signal<ElectronBridgeAppUpdateStatus | null>(null);

    /** Installed version of the app, known locally. */
    readonly version = signal(this.dataService.getAppVersion());

    private unsubscribeStatus: (() => void) | null = null;

    /** Subscribes to status pushes and kicks off the initial status load */
    init(): void {
        this.bindStatusEvents();
        void this.loadStatus();
    }

    dispose(): void {
        this.unsubscribeStatus?.();
        this.unsubscribeStatus = null;
    }

    async checkForAppUpdate(): Promise<void> {
        if (!this.runtime.isElectron || !window.electron?.checkForAppUpdate) {
            return;
        }

        this.status.set(await window.electron.checkForAppUpdate());
    }

    async downloadAppUpdate(): Promise<void> {
        if (!this.runtime.isElectron || !window.electron?.downloadAppUpdate) {
            return;
        }

        this.status.set(await window.electron.downloadAppUpdate());
    }

    async installAppUpdate(): Promise<void> {
        if (!this.runtime.isElectron) {
            return;
        }

        // Installing quits the app; AppUpdateInstallService owns the whole
        // choreography of standing the unsaved-settings unload guard down
        // for that quit and restoring it when the quit provably fails.
        const status = await this.installService.installAppUpdate();

        if (status) {
            this.status.set(status);
        }
    }

    openManualAppUpdate(): void {
        const manualDownloadUrl = this.status()?.manualDownloadUrl;

        if (!manualDownloadUrl) {
            return;
        }

        window.open(manualDownloadUrl, '_blank', 'noreferrer');
    }

    openReleaseNotes(): void {
        const status = this.status();
        const isUpdateRelease =
            status?.status === ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Available ||
            status?.status ===
                ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Downloading ||
            status?.status === ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Downloaded;
        const initialReleaseNotesVersion = isUpdateRelease
            ? (status?.latestVersion ??
              status?.release?.version ??
              status?.currentVersion)
            : status?.currentVersion;

        AppUpdateReleaseNotesDialogComponent.open(this.matDialog, {
            ...(!isUpdateRelease ? { fallbackToLatest: true } : {}),
            initialVersion: initialReleaseNotesVersion,
        });
    }

    private bindStatusEvents(): void {
        if (
            !this.runtime.isElectron ||
            !window.electron?.onAppUpdateStatusChange
        ) {
            return;
        }

        this.unsubscribeStatus = window.electron.onAppUpdateStatusChange(
            (status) => {
                this.status.set(status);
            }
        );
    }

    /**
     * The updater IPC handlers can still be registering while the settings
     * page mounts, so the first load retries until the bridge answers.
     */
    private async loadStatus(): Promise<void> {
        if (!this.runtime.isElectron) {
            return;
        }

        let lastError: unknown;

        for (
            let attempt = 1;
            attempt <= APP_UPDATE_STATUS_LOAD_ATTEMPTS;
            attempt += 1
        ) {
            const electron = window.electron;

            if (electron?.getAppUpdateStatus) {
                try {
                    this.status.set(await electron.getAppUpdateStatus());
                    return;
                } catch (error) {
                    lastError = error;
                }
            }

            if (attempt === APP_UPDATE_STATUS_LOAD_ATTEMPTS) {
                console.warn(
                    'Failed to load app update status:',
                    lastError ??
                        new Error('Desktop app update bridge is unavailable')
                );
                return;
            }

            await this.waitForRetry();
        }
    }

    private async waitForRetry(): Promise<void> {
        await new Promise<void>((resolve) => {
            setTimeout(resolve, APP_UPDATE_STATUS_LOAD_RETRY_DELAY_MS);
        });
    }
}
