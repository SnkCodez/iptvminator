import { join } from 'path';
import {
    IPTVMINATOR_USER_DATA_FOLDER,
    resolveElectronUserDataPath,
} from './electron-user-data';

describe('resolveElectronUserDataPath', () => {
    const appData = join('home', 'example-user', 'AppData', 'Roaming');

    it('uses iptvminator’s own folder under the application-data directory', () => {
        expect(resolveElectronUserDataPath(appData, null)).toBe(
            join(appData, 'iptvminator')
        );
        expect(IPTVMINATOR_USER_DATA_FOLDER).toBe('iptvminator');
    });

    it('never resolves to a folder used by the official IPTVnator', () => {
        const resolved = resolveElectronUserDataPath(appData, null);

        for (const official of ['IPTVnator', 'electron-backend', 'Electron']) {
            expect(resolved.toLowerCase()).not.toBe(
                join(appData, official).toLowerCase()
            );
        }
    });

    it('lets the E2E user-data override win', () => {
        const override = join('tmp', 'e2e-run', 'user-data');

        expect(resolveElectronUserDataPath(appData, override)).toBe(override);
    });
});
