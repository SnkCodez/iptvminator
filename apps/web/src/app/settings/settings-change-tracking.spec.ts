import { createSettingsForm } from './settings-form.utils';
import { FormBuilder } from '@angular/forms';
import {
    diffSettingsValues,
    SETTINGS_RESTART_CONTROLS,
} from './settings-change-tracking';

describe('settings change tracking', () => {
    it('lists the leaf values that differ, nested groups per leaf', () => {
        const saved = {
            theme: 'dark',
            dashboardRails: { hero: true, continueWatching: true },
            epgUrl: ['a'],
            tmdb: { enabled: false, apiKey: '' },
        };
        const current = {
            theme: 'light',
            dashboardRails: { hero: false, continueWatching: false },
            epgUrl: ['a', 'b'],
            tmdb: { enabled: false, apiKey: '' },
        };

        expect(diffSettingsValues(current, saved)).toEqual([
            'theme',
            'dashboardRails.hero',
            'dashboardRails.continueWatching',
            'epgUrl',
        ]);
        expect(diffSettingsValues(saved, saved)).toEqual([]);
    });

    it('treats a missing value and null alike, and arrays as one value', () => {
        expect(diffSettingsValues({ a: null }, { a: undefined })).toEqual([]);
        expect(diffSettingsValues({ a: [1, 2] }, { a: [2, 1] })).toEqual(['a']);
        expect(diffSettingsValues({ a: 1 }, {})).toEqual(['a']);
    });

    it('names the row label for every restart control', () => {
        const form = createSettingsForm(new FormBuilder(), true);
        for (const control of Object.keys(SETTINGS_RESTART_CONTROLS)) {
            expect(control in form.controls).toBe(true);
            expect(SETTINGS_RESTART_CONTROLS[control]).toMatch(/^SETTINGS\./);
        }
    });
});
