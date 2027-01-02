import {
    buildXtreamImportPhaseLabel,
    buildXtreamRefreshPreparationPhaseLabel,
} from './workspace-shell-import-labels';

const translate = (key: string): string => key;

describe('the sync scene phase lines', () => {
    it.each([
        [null, 'STARTING'],
        ['loading-categories', 'CATEGORIES'],
        ['loading-live', 'LIVE'],
        ['loading-movies', 'MOVIES'],
        ['loading-series', 'SERIES'],
        ['saving-categories', 'SAVING'],
        ['saving-content', 'SAVING'],
        ['preparing-content', 'PREPARING'],
        ['loading-cached', 'CACHED'],
        ['restoring-favorites', 'FAVORITES'],
        ['restoring-recently-viewed', 'RECENT'],
    ])('import phase %s has its own line (%s)', (phase, key) => {
        expect(buildXtreamImportPhaseLabel(phase, translate)).toBe(
            `WORKSPACE.SHELL.SYNC_SCENE_${key}`
        );
    });

    it.each([
        ['collecting-user-data', 'KEEPING'],
        ['deleting-content', 'CLEARING_CONTENT'],
        ['deleting-categories', 'CLEARING_CATEGORIES'],
        [null, 'KEEPING'],
    ])('refresh phase %s has its own line (%s)', (phase, key) => {
        expect(buildXtreamRefreshPreparationPhaseLabel(phase, translate)).toBe(
            `WORKSPACE.SHELL.SYNC_SCENE_${key}`
        );
    });
});
