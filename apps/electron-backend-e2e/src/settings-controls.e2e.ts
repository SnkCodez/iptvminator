import {
    closeElectronApp,
    expect,
    launchElectronApp,
    openSettings,
    openSettingsSection,
    saveSettings,
    test,
} from './electron-test-fixtures';

for (const theme of ['Light', 'Dark'] as const) {
    test(`@settings @electron ${theme} desktop settings actions use shared kit roles`, async ({
        dataDir,
    }) => {
        const app = await launchElectronApp(dataDir);
        const page = app.mainWindow;
        try {
            await openSettings(page);
            await openSettingsSection(page, 'appearance');
            await page
                .getByTestId('select-theme')
                .getByRole('radio', { name: theme, exact: true })
                .click();
            await saveSettings(page);
            await openSettingsSection(page, 'about');
            await expect(page.locator('html')).toHaveCSS('user-select', 'none');
            // Updates are disabled, so About has no update buttons to measure;
            // the shared kit roles are checked on the EPG actions below.
            await expect(page.getByTestId('app-update-status')).toContainText(
                'Updates are disabled in this version'
            );
            await expect(page.getByTestId('app-update-check')).toHaveCount(0);

            await openSettingsSection(page, 'epg');
            const add = page.getByRole('button', {
                name: 'Add EPG source',
                exact: true,
            });
            await expect(add).toHaveCSS('border-top-left-radius', '10px');
            await add.click();
            await expect(add).toHaveCSS('border-top-style', 'none');
            const browse = page.getByRole('button', {
                name: 'Choose a local XMLTV file…',
                exact: true,
            });
            await expect(browse).toHaveCSS('height', '32px');
            await expect(browse).toHaveCSS('border-top-left-radius', '8px');
            await expect(
                page.getByRole('button', { name: 'Refresh EPG', exact: true })
            ).toBeDisabled();
        } finally {
            await closeElectronApp(app);
        }
    });
}
