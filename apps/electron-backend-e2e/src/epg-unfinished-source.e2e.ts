import {
    closeElectronApp,
    expect,
    launchElectronApp,
    openSettings,
    openSettingsSection,
    saveSettings,
    test,
} from './electron-test-fixtures';

/**
 * Settings save themselves; the one thing leaving can still ask about is an
 * EPG source row with something typed that is not a source yet. It was never
 * saved, so leaving removes it: OK (focused) removes it and leaves, Cancel
 * stays on that row, and the arrows move between the two.
 */
test('@epg @electron @settings leaving with an unfinished EPG row asks to remove it', async ({
    dataDir,
}) => {
    const app = await launchElectronApp(dataDir);
    const page = app.mainWindow;
    const leave = () => page.locator('a[href$="/workspace/dashboard"]').click();
    const addRow = () =>
        page.getByRole('button', { name: 'Add EPG source' }).click();
    const rows = page.getByTestId('epg-source-input');
    try {
        await openSettings(page);
        await openSettingsSection(page, 'epg');

        // A row still empty just goes, without a question.
        await addRow();
        await expect(rows).toHaveCount(1);
        await leave();
        await page.waitForURL(/\/workspace\/dashboard$/);
        await expect(page.getByRole('dialog')).toHaveCount(0);

        // Something typed that is not a source: never saved, and it holds
        // nothing else back.
        await openSettings(page);
        await openSettingsSection(page, 'epg');
        await addRow();
        await rows.first().fill('guide.example');
        await saveSettings(page);

        await leave();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toContainText('Invalid guide source');
        const confirm = dialog.getByTestId('confirm-dialog-confirm');
        const cancel = dialog.getByTestId('confirm-dialog-cancel');
        await expect(confirm).toHaveText('Remove and leave');
        await expect(confirm).toBeFocused();
        await page.keyboard.press('ArrowLeft');
        await expect(cancel).toBeFocused();
        await page.keyboard.press('ArrowRight');
        await expect(confirm).toBeFocused();

        // Cancel stays in settings, on that row.
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('Enter');
        await expect(dialog).toHaveCount(0);
        await expect(page).toHaveURL(/\/workspace\/settings\/epg$/);
        await expect(rows.first()).toBeFocused();
        await expect(rows.first()).toHaveValue('guide.example');

        // Leaving from another section: Cancel brings the guide page back,
        // on that row.
        await openSettingsSection(page, 'general');
        await expect(rows).toHaveCount(0);
        await leave();
        await expect(cancel).toBeVisible();
        await cancel.click();
        await expect(page).toHaveURL(/\/workspace\/settings\/epg$/);
        await expect(rows.first()).toBeFocused();

        // OK removes it and leaves.
        await leave();
        await expect(confirm).toBeFocused();
        await page.keyboard.press('Enter');
        await page.waitForURL(/\/workspace\/dashboard$/);

        await openSettings(page);
        await openSettingsSection(page, 'epg');
        await expect(rows).toHaveCount(0);
    } finally {
        await closeElectronApp(app);
    }
});
