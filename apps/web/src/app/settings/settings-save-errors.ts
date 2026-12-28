/** The settings were stored, but the desktop backend did not take them. */
export class SettingsRuntimeUpdateError extends Error {
    constructor(readonly cause: unknown) {
        super('SETTINGS.SETTINGS_RUNTIME_UPDATE_FAILED');
    }
}
