import type { ElectronBridgeRemoteControlStatus } from '@iptvnator/shared/interfaces';

/**
 * The theme colours of the channel card (banner L2), as `#RRGGBB`: what
 * Media3 and tv.js paint it with, so both look the same in every theme.
 */
export interface TvShellChannelCardColours {
    /** The accent fill (the logo ring). */
    accent: string;
    /** Text on the accent fill (the initials). */
    onAccent: string;
    /** The accent as text: the channel number. */
    accentText: string;
    /** The card's background (drawn semi-transparent). */
    surface: string;
    /** The channel name. */
    text: string;
    /** Programme, times and time left. */
    textSecondary: string;
    /** The programme bar. */
    progress: string;
    /** The bar's rail, as seen on the surface. */
    progressRail: string;
}

/**
 * The live channel for the channel card (banner L2) of Media3 and tv.js. The
 * first three fields are the strip's of before (kept for what reads them).
 */
export interface TvShellChannelCard {
    /** The channel name alone. */
    name: string;
    /** "4. Channel": number and name. */
    title: string;
    /** "Programme · 20:00–21:00", '' without a guide. */
    programme: string;
    /** The channel's number in its list (from 1), or null. */
    number: number | null;
    /** The logo: an absolute http(s) URL, or '' (then the initials). */
    logo: string;
    /** One or two letters or digits for the logo circle without a logo. */
    initials: string;
    /** The current programme's title, '' without a guide. */
    epgTitle: string;
    /** Start and end of the programme in ms since 1970 (UTC), or null. */
    epgStart: number | null;
    epgEnd: number | null;
    /** The theme's colours, or null when they cannot be read. */
    colours: TvShellChannelCardColours | null;
}

const MAX_TEXT = 200;
const MAX_LOGO = 2048;

/** A guide time as ms, or null when the guide gave no usable time. */
function time(value: string | undefined): number | null {
    const ms = value ? new Date(value).getTime() : NaN;
    return Number.isFinite(ms) ? ms : null;
}

/** Only an absolute http(s) address can be loaded by Media3. */
function logoUrl(value: string | undefined): string {
    const text = value?.trim() ?? '';
    if (!text || text.length > MAX_LOGO) return '';
    try {
        const url = new URL(text);
        return url.protocol === 'http:' || url.protocol === 'https:'
            ? url.href
            : '';
    } catch {
        return '';
    }
}

/**
 * "BBC One HD" → "BO"; "Telemundo" → "TE"; "24 Horas" → "2H"; signs and a
 * leading list number ("4. Canal") do not count. '' when nothing is left.
 */
export function channelInitials(name: string): string {
    const words = name
        .replace(/^\s*\d+\s*[.)-]\s+/u, '')
        .split(/\s+/u)
        .map((word) => word.replace(/[^\p{L}\p{N}]/gu, ''))
        .filter(Boolean);
    const letters =
        words.length > 1
            ? [...words[0]].slice(0, 1).concat([...words[1]].slice(0, 1))
            : [...(words[0] ?? '')].slice(0, 2);
    return letters.join('').toLocaleUpperCase();
}

/**
 * The card for a live channel, from the status the live pages keep for a
 * remote control; null outside a live channel. `colours` from
 * `tvShellChannelCardColours`.
 */
export function tvShellChannelCard(
    status: ElectronBridgeRemoteControlStatus,
    strip: { title: string; programme: string },
    colours: TvShellChannelCardColours | null
): TvShellChannelCard | null {
    if (!status.isLiveView || !status.channelName) return null;
    const name = status.channelName.trim().slice(0, MAX_TEXT);
    const start = time(status.epgStart);
    let end = time(status.epgEnd);
    if (start === null || (end !== null && end <= start)) end = null;
    const number = Number.isInteger(status.channelNumber)
        ? (status.channelNumber as number)
        : null;
    return {
        name,
        title: strip.title,
        programme: strip.programme,
        number: number !== null && number > 0 ? number : null,
        logo: logoUrl(status.channelLogo),
        initials: channelInitials(name),
        epgTitle: (status.epgTitle?.trim() ?? '').slice(0, MAX_TEXT),
        epgStart: start,
        epgEnd: end,
        colours,
    };
}

/** The theme variables each card colour comes from. */
export const TV_SHELL_CHANNEL_CARD_VARIABLES: Readonly<
    Record<keyof TvShellChannelCardColours, string>
> = {
    accent: '--app-selection-color',
    onAccent: '--app-selection-on-color',
    accentText: '--app-accent-text',
    surface: '--app-widget-header-bg',
    text: '--app-on-surface',
    textSecondary: '--app-body-color',
    progress: '--app-progress-color',
    progressRail: '--app-progress-rail',
};

type Rgba = [number, number, number, number];

/** "rgb(…)", "rgba(…)" or "color(srgb …)" (how browsers give a computed colour). */
function parseColour(value: string): Rgba | null {
    const rgb = /^rgba?\(([^)]+)\)$/.exec(value.trim());
    if (rgb) {
        const [r, g, b, a = '1'] = rgb[1].split(/[\s,/]+/).filter(Boolean);
        const parts = [r, g, b].map(Number);
        const alpha = a.endsWith('%') ? parseFloat(a) / 100 : Number(a);
        return parts.every(Number.isFinite) && Number.isFinite(alpha)
            ? [parts[0], parts[1], parts[2], alpha]
            : null;
    }
    const srgb = /^color\(srgb ([^)]+)\)$/.exec(value.trim());
    if (srgb) {
        const [r, g, b, a = '1'] = srgb[1]
            .split(/[\s/]+/)
            .filter(Boolean);
        const parts = [r, g, b].map((part) => Number(part) * 255);
        const alpha = Number(a);
        return parts.every(Number.isFinite) && Number.isFinite(alpha)
            ? [parts[0], parts[1], parts[2], alpha]
            : null;
    }
    return null;
}

/** `top` over the opaque `below`, as #RRGGBB. */
function hexOver(top: Rgba, below: Rgba): string {
    const [r, g, b, a] = top;
    return (
        '#' +
        [r, g, b]
            .map((channel, i) =>
                Math.round(channel * a + below[i] * (1 - a))
                    .toString(16)
                    .padStart(2, '0')
            )
            .join('')
            .toUpperCase()
    );
}

/** "#RRGGBB" back to an opaque colour. */
function toRgba(hex: string): Rgba {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
}

/** WCAG contrast of two opaque colours. */
function contrast(a: Rgba, b: Rgba): number {
    const lum = ([r, g, b]: Rgba) =>
        [r, g, b]
            .map((c) => c / 255)
            .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
            .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

/** The card's bar keeps 3:1 on its rail (SPEC-temas §3.9). */
const MIN_BAR_CONTRAST = 3;
/** The card's own rail when the theme's is too close to the bar: the text, faint, on the surface. */
const CARD_RAIL_TEXT = 0.08;

/**
 * The card's colours as the page paints them on `element` (the theme's
 * element: body). Each variable is resolved by the browser itself (it may be a
 * var() of a var(), a colour-mix or carry transparency) and made opaque over
 * the surface, so Media3 gets plain #RRGGBB. Null if one cannot be read (an
 * old WebView): Media3 then keeps its dark card.
 */
export function tvShellChannelCardColours(
    element: Element | null | undefined
): TvShellChannelCardColours | null {
    const view = element?.ownerDocument?.defaultView;
    if (!element || !view) return null;
    const probe = element.ownerDocument.createElement('span');
    probe.style.display = 'none';
    element.appendChild(probe);
    try {
        const read = (variable: string): Rgba | null => {
            probe.style.color = '';
            probe.style.color = `var(${variable})`;
            return parseColour(view.getComputedStyle(probe).color);
        };
        const surface = read(TV_SHELL_CHANNEL_CARD_VARIABLES.surface);
        if (!surface) return null;
        const base: Rgba = [...surface.slice(0, 3), 1] as Rgba;
        const out = {} as TvShellChannelCardColours;
        const opaque = {} as Record<keyof TvShellChannelCardColours, Rgba>;
        for (const [key, variable] of Object.entries(
            TV_SHELL_CHANNEL_CARD_VARIABLES
        ) as [keyof TvShellChannelCardColours, string][]) {
            const colour = read(variable);
            if (!colour) return null;
            out[key] = hexOver(colour, base);
            opaque[key] = toRgba(out[key]);
        }
        // Some themes draw their rail as the separator, too close to the bar for the
        // card (Light, High contrast): the card's rail is then the text, faint, on the
        // surface. The rest of the app keeps the theme's rail.
        if (contrast(opaque.progress, opaque.progressRail) < MIN_BAR_CONTRAST) {
            const [r, g, b] = opaque.text;
            out.progressRail = hexOver([r, g, b, CARD_RAIL_TEXT], base);
        }
        return out;
    } finally {
        probe.remove();
    }
}
