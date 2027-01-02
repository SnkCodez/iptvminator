import { readFileSync } from 'fs';
import { join } from 'path';
import {
    MAIN_WINDOW_BACKGROUND_COLORS,
    mainWindowBackgroundColor,
} from './main-window-first-show';

/** The first background colour a CSS rule body declares, upper case. */
function firstBackground(rule: string | undefined): string | undefined {
    return rule
        ?.match(/background(?:-color)?:\s*(#[0-9a-f]{6})/i)?.[1]
        ?.toUpperCase();
}

describe('main window background', () => {
    // The page's start screen (apps/web/src/index.html, inlined CSS).
    const html = readFileSync(
        join(__dirname, '../../../../web/src/index.html'),
        'utf8'
    );
    // The first rule of each selector: a later one (reduced motion) only
    // swaps the scene image.
    const rules = new Map<string, string>();
    for (const [, selector, body] of html.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!rules.has(selector.trim())) rules.set(selector.trim(), body);
    }

    it('opens in the colour #initial-splash paints first, for each scene', () => {
        // Night: the start screen itself; Day: its [data-splash=day] rule.
        expect(firstBackground(rules.get('#initial-splash'))).toBe(
            MAIN_WINDOW_BACKGROUND_COLORS.night
        );
        expect(
            firstBackground(rules.get('[data-splash=day] #initial-splash'))
        ).toBe(MAIN_WINDOW_BACKGROUND_COLORS.day);
    });

    it('picks the stored scene, and Night without one or for junk', () => {
        expect(mainWindowBackgroundColor('day')).toBe('#FBE9D7');
        expect(mainWindowBackgroundColor('night')).toBe('#1E1840');
        expect(mainWindowBackgroundColor(undefined)).toBe('#1E1840');
        expect(mainWindowBackgroundColor('sunset')).toBe('#1E1840');
    });
});
