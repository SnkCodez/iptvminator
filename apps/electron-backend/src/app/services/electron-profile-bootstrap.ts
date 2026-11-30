import { app } from 'electron';
import { getElectronUserDataPath } from '@iptvnator/shared/database';
import { resolveElectronUserDataPath } from './electron-user-data';
import { activateSourceServerProfile } from './source-server-config';

activateSourceServerProfile();

app.setPath(
    'userData',
    resolveElectronUserDataPath(
        app.getPath('appData'),
        getElectronUserDataPath()
    )
);
