import { EventEmitter } from 'events';
import { ELECTRON_BRIDGE_APP_UPDATE_STATUSES } from '@iptvnator/shared/interfaces';
import { AppUpdateService } from './app-update.service';

class FakeUpdater extends EventEmitter {
    autoDownload = true;
    autoInstallOnAppQuit = true;
    allowPrerelease = false;
    allowDowngrade = false;
    channel: string | null = null;
    setFeedURL = jest.fn();
    checkForUpdates = jest.fn().mockResolvedValue(null);
    downloadUpdate = jest.fn().mockResolvedValue([]);
    quitAndInstall = jest.fn();
}

function createDisabledService(platform: NodeJS.Platform) {
    const updater = new FakeUpdater();
    const updaterFactory = jest.fn(() => updater);
    const releaseFetcher = jest.fn();
    const send = jest.fn();
    const service = new AppUpdateService({
        app: { getVersion: () => '0.25.0', isPackaged: true },
        getMainWindow: () => ({ isDestroyed: () => false, webContents: { send } }),
        platform,
        processEnv: { APPIMAGE: '/tmp/example.AppImage' },
        releaseFetcher,
        updatesDisabled: true,
        updater: updaterFactory,
    });

    return { releaseFetcher, send, service, updater, updaterFactory };
}

describe('AppUpdateService with updates disabled', () => {
    it.each(['win32', 'darwin', 'linux'] as const)(
        'never contacts a release feed in a packaged %s build',
        async (platform) => {
            const { releaseFetcher, service, updater, updaterFactory } =
                createDisabledService(platform);

            await service.checkForUpdatesOnStartup();
            const status = await service.checkForUpdates();
            await service.downloadUpdate();
            service.setChannel('nightly');

            expect(status).toEqual(
                expect.objectContaining({
                    disabled: true,
                    manualDownloadUrl: '',
                    status: ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Unsupported,
                    supportedSelfUpdate: false,
                })
            );
            expect(updaterFactory).not.toHaveBeenCalled();
            expect(updater.checkForUpdates).not.toHaveBeenCalled();
            expect(updater.downloadUpdate).not.toHaveBeenCalled();
            expect(releaseFetcher).not.toHaveBeenCalled();
        }
    );

    it('does not fetch release notes from the official repository', async () => {
        const { releaseFetcher, service } = createDisabledService('win32');

        await expect(service.getReleaseNotes()).rejects.toThrow(
            'App updates are disabled in this build.'
        );
        expect(releaseFetcher).not.toHaveBeenCalled();
    });

    it('never offers an install', () => {
        const { send, service } = createDisabledService('win32');

        service.setChannel('nightly');

        for (const [, payload] of send.mock.calls) {
            expect(payload.manualDownloadUrl).toBe('');
            expect(payload.status).not.toBe(
                ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Available
            );
        }
        expect(service.getStatus().manualDownloadUrl).toBe('');
    });
});
