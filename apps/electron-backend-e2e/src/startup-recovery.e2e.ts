import type { ElectronApplication } from '@playwright/test';
import {
    test,
    expect,
    launchElectronApp,
    closeElectronApp,
    openSettingsSection,
} from './electron-test-fixtures';

async function setSourceReadFailure(app: ElectronApplication, failed: boolean) {
    await app.evaluate(({ ipcMain }, fail) => {
        if (!fail) return;
        ipcMain.removeHandler('DB_GET_APP_PLAYLIST_METAS');
        ipcMain.handle('DB_GET_APP_PLAYLIST_METAS', () => {
            throw new Error('Synthetic source read failure');
        });
        // The app's own update status is left in place: IPTVminator ships with
        // updates disabled, and recovery must not offer them.
    }, failed);
}

const UPDATES_DISABLED = 'Updates are disabled in this version';

test('recovers settings from a failed source read without offering updates @electron @settings @persistence @window', async ({
    dataDir,
}) => {
    const desktop = await launchElectronApp(dataDir);
    try {
        await setSourceReadFailure(desktop.electronApp, true);
        await desktop.electronApp.evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows()[0].webContents.reload()
        );
        const page = desktop.mainWindow;
        await expect(
            page.getByRole('heading', {
                name: 'Your sources could not be loaded',
            })
        ).toBeVisible();
        await expect(
            page.getByRole('button', { name: 'Open settings', exact: true })
        ).toBeVisible();
        if (process.platform !== 'darwin') {
            await desktop.electronApp.evaluate(({ Menu }) => {
                Reflect.set(globalThis, 'syntheticMenuShown', false);
                Menu.getApplicationMenu()!.once('menu-will-show', () =>
                    Reflect.set(globalThis, 'syntheticMenuShown', true)
                );
            });
            await page
                .getByRole('button', { name: 'Open menu', exact: true })
                .click();
            await expect
                .poll(() =>
                    desktop.electronApp.evaluate(() =>
                        Reflect.get(globalThis, 'syntheticMenuShown')
                    )
                )
                .toBe(true);
            await desktop.electronApp.evaluate(({ Menu }) =>
                Menu.getApplicationMenu()!.closePopup()
            );
        }
        await page.getByTestId('startup-open-settings').click();
        await expect(page.getByTestId('settings-container')).toBeVisible();
        await expect(
            page.getByTestId('settings-library-unavailable')
        ).toBeVisible();

        // Updates are disabled: no native menu command checks for them, and
        // About says so instead of offering a check.
        expect(
            await desktop.electronApp.evaluate(
                ({ Menu }) =>
                    Menu.getApplicationMenu()!.getMenuItemById(
                        'app-check-for-updates'
                    ) === null
            )
        ).toBe(true);
        await openSettingsSection(page, 'about');
        await expect(page.getByTestId('app-update-status')).toContainText(
            UPDATES_DISABLED
        );
        await expect(page.getByTestId('app-update-check')).toHaveCount(0);

        // Native commands must use the same route-safe path as the screen.
        await desktop.electronApp.evaluate(({ Menu }) => {
            Menu.getApplicationMenu()!.getMenuItemById('app-settings')!.click();
        });
        await expect(page).toHaveURL(/\/workspace\/settings\/general/);
        await openSettingsSection(page, 'appearance');
        const theme = page.getByTestId('select-theme');
        await theme.getByRole('radio', { name: 'Dark', exact: true }).click();
        await page.getByTestId('save-settings').click();
        await expect(page.getByTestId('save-settings')).toBeHidden();
        await page.evaluate(() => {
            window.history.pushState({}, '', '/workspace/dashboard');
            window.dispatchEvent(new PopStateEvent('popstate'));
        });
        await expect(page.getByTestId('startup-open-settings')).toBeVisible();
        await expect(page.locator('mat-snack-bar-container')).toBeHidden();
        await page.screenshot({
            path: test.info().outputPath('recovery-dark.png'),
        });
        await expect(
            page.getByRole('button', { name: 'Open settings', exact: true })
        ).toBeVisible();
        await page.getByTestId('startup-open-settings').click();
        await openSettingsSection(page, 'appearance');
        await theme.getByRole('radio', { name: 'Light', exact: true }).click();
        await page.getByTestId('save-settings').click();
        await expect(page.getByTestId('save-settings')).toBeHidden();
        await page.evaluate(() => {
            window.history.pushState({}, '', '/workspace/dashboard');
            window.dispatchEvent(new PopStateEvent('popstate'));
        });
        await expect(page.getByTestId('startup-open-settings')).toBeVisible();
        await expect(page.getByTestId('startup-check-updates')).toHaveCount(0);
        await expect(page.locator('mat-snack-bar-container')).toBeHidden();
        await page.screenshot({
            path: test.info().outputPath('recovery-light.png'),
        });
    } finally {
        await closeElectronApp(desktop);
    }
});

test('keeps the Recent keyboard shortcut without reloading @electron @keyboard', async ({
    dataDir,
}) => {
    const desktop = await launchElectronApp(dataDir);
    try {
        const page = desktop.mainWindow;
        const viewRoles = await desktop.electronApp.evaluate(({ Menu }) => {
            const view = Menu.getApplicationMenu()!.items.find(
                (item) => item.role?.toLowerCase() === 'viewmenu'
            );
            return view!.submenu!.items.map((item) => item.role);
        });
        expect(viewRoles).not.toContain('reload');
        expect(viewRoles).not.toContain('forcereload');
        await page.evaluate(() =>
            Reflect.set(window, 'recentShortcutDocument', true)
        );
        await page.keyboard.press(
            process.platform === 'darwin' ? 'Meta+r' : 'Control+r'
        );
        await expect(page).toHaveURL(/\/workspace\/global-recent/);
        expect(
            await page.evaluate(() =>
                Reflect.get(window, 'recentShortcutDocument')
            )
        ).toBe(true);
    } finally {
        await closeElectronApp(desktop);
    }
});
