import {
    channelInitials,
    TV_SHELL_CHANNEL_CARD_VARIABLES,
    tvShellChannelCard,
    tvShellChannelCardColours,
} from './tv-shell-channel-card';

const strip = { title: '4. Example News', programme: '' };
const live = {
    portal: 'm3u' as const,
    isLiveView: true,
    channelName: 'Example News',
};

describe('tvShellChannelCard', () => {
    it('is null outside a live channel', () => {
        expect(
            tvShellChannelCard({ portal: 'm3u', isLiveView: false }, strip, null)
        ).toBeNull();
        expect(
            tvShellChannelCard({ portal: 'm3u', isLiveView: true }, strip, null)
        ).toBeNull();
    });

    it('keeps only an absolute http(s) logo', () => {
        const logo = (channelLogo: string | undefined) =>
            tvShellChannelCard({ ...live, channelLogo }, strip, null)?.logo;
        expect(logo('https://logos.example.test/a.png')).toBe(
            'https://logos.example.test/a.png'
        );
        expect(logo(' http://logos.example.test/b.png ')).toBe(
            'http://logos.example.test/b.png'
        );
        expect(logo('/misc/logos/c.png')).toBe('');
        expect(logo('logo.png')).toBe('');
        expect(logo('data:image/png;base64,AAAA')).toBe('');
        expect(logo('javascript:alert(1)')).toBe('');
        expect(logo('https://logos.example.test/' + 'x'.repeat(2100))).toBe(
            ''
        );
        expect(logo(undefined)).toBe('');
    });

    it('gives the programme times as ms, and no end before the start', () => {
        const card = (epgStart?: string, epgEnd?: string) =>
            tvShellChannelCard({ ...live, epgStart, epgEnd }, strip, null);
        expect(card('2026-12-06T08:00:00Z', '2026-12-06T09:00:00Z')).toEqual(
            expect.objectContaining({
                epgStart: Date.UTC(2026, 11, 6, 8),
                epgEnd: Date.UTC(2026, 11, 6, 9),
            })
        );
        expect(card('2026-12-06T08:00:00Z', '2026-12-06T07:00:00Z')).toEqual(
            expect.objectContaining({ epgEnd: null })
        );
        expect(card('not a time', '2026-12-06T09:00:00Z')).toEqual(
            expect.objectContaining({ epgStart: null, epgEnd: null })
        );
        expect(card()).toEqual(
            expect.objectContaining({ epgStart: null, epgEnd: null })
        );
    });

    it('keeps a channel number only when it is a positive whole number', () => {
        const number = (channelNumber?: number) =>
            tvShellChannelCard({ ...live, channelNumber }, strip, null)?.number;
        expect(number(12)).toBe(12);
        expect(number(0)).toBeNull();
        expect(number(2.5)).toBeNull();
        expect(number(undefined)).toBeNull();
    });
});

describe('channelInitials', () => {
    it.each([
        ['Example News HD', 'EN'],
        ['Telemundo', 'TE'],
        ['24 Horas', '2H'],
        ['4. Canal Uno', 'CU'],
        ['  ¡Música!  ', 'MÚ'],
        ['Ñandú TV', 'ÑT'],
        ['+++', ''],
        ['', ''],
    ])('%s → %s', (name, initials) => {
        expect(channelInitials(name)).toBe(initials);
    });
});

describe('tvShellChannelCardColours', () => {
    /** A page whose theme variables resolve to `colours` (by variable). */
    function themed(colours: Record<string, string>): Element {
        const body = document.createElement('div');
        document.body.appendChild(body);
        jest.spyOn(window, 'getComputedStyle').mockImplementation(
            (element) =>
                ({
                    color:
                        colours[
                            /var\((--[a-z0-9-]+)\)/.exec(
                                (element as HTMLElement).style.color
                            )?.[1] ?? ''
                        ] ?? '',
                }) as CSSStyleDeclaration
        );
        return body;
    }

    afterEach(() => jest.restoreAllMocks());

    it('gives every colour as #RRGGBB, transparent ones over the surface', () => {
        const v = TV_SHELL_CHANNEL_CARD_VARIABLES;
        const page = themed({
            [v.accent]: 'rgb(224, 122, 168)',
            [v.onAccent]: 'rgb(27, 22, 51)',
            [v.accentText]: 'rgb(111, 64, 100)',
            [v.surface]: 'rgb(247, 203, 165)',
            [v.text]: 'rgb(27, 22, 51)',
            [v.textSecondary]: 'rgb(75, 58, 122)',
            [v.progress]: 'color(srgb 0.435 0.251 0.392)',
            // The theme's text at 12 % over the surface.
            [v.progressRail]: 'color(srgb 0.106 0.086 0.2 / 0.12)',
        });
        expect(tvShellChannelCardColours(page)).toEqual({
            accent: '#E07AA8',
            onAccent: '#1B1633',
            accentText: '#6F4064',
            surface: '#F7CBA5',
            text: '#1B1633',
            textSecondary: '#4B3A7A',
            progress: '#6F4064',
            progressRail: '#DDB597',
        });
    });

    it('gives the card its own faint rail when the theme rail is under 3:1 to the bar', () => {
        const v = TV_SHELL_CHANNEL_CARD_VARIABLES;
        // Light: the blue bar on the separator rail is 2.73:1.
        const page = themed({
            [v.accent]: 'rgb(47, 123, 255)',
            [v.onAccent]: 'rgb(238, 244, 255)',
            [v.accentText]: 'rgb(47, 123, 255)',
            [v.surface]: 'rgb(250, 251, 252)',
            [v.text]: 'rgb(29, 27, 30)',
            [v.textSecondary]: 'rgb(74, 80, 96)',
            [v.progress]: 'rgb(47, 123, 255)',
            [v.progressRail]: 'rgb(215, 216, 217)',
        });
        // The text at 8 % over the surface: 3.20:1 to the bar.
        expect(tvShellChannelCardColours(page)?.progressRail).toBe('#E8E9EA');
    });

    it('is null when a colour cannot be read (an old WebView)', () => {
        const v = TV_SHELL_CHANNEL_CARD_VARIABLES;
        const page = themed({
            [v.surface]: 'rgb(0, 0, 0)',
            [v.accent]: 'color-mix(in srgb, red 50%, blue)',
        });
        expect(tvShellChannelCardColours(page)).toBeNull();
        expect(tvShellChannelCardColours(null)).toBeNull();
    });

    it('leaves nothing behind in the page', () => {
        const v = TV_SHELL_CHANNEL_CARD_VARIABLES;
        const page = themed(
            Object.fromEntries(
                Object.values(v).map((name) => [name, 'rgb(1, 2, 3)'])
            )
        );
        tvShellChannelCardColours(page);
        expect(page.childElementCount).toBe(0);
    });
});
