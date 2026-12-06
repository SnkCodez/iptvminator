import { signal } from '@angular/core';
import {
    persistSubtitleLanguage,
    persistSubtitleStyle,
    readStoredSubtitleLanguage,
    readStoredSubtitleStyle,
    SUBTITLE_BACKGROUND_PRESETS,
    SUBTITLE_COLOR_PRESETS,
    SUBTITLE_POSITION_PRESETS,
    SUBTITLE_SIZE_PRESETS,
} from '@iptvnator/ui/playback';
import type {
    PlayerSubtitleStyle,
    SubtitleBackground,
    SubtitlePosition,
} from '@iptvnator/shared/interfaces';

/** Subtitle languages offered, by their own names (ISO 639-1 codes). */
export const SUBTITLE_LANGUAGES: ReadonlyArray<{ code: string; name: string }> =
    [
        { code: 'es', name: 'Español' },
        { code: 'en', name: 'English' },
        { code: 'pt', name: 'Português' },
        { code: 'fr', name: 'Français' },
        { code: 'it', name: 'Italiano' },
        { code: 'de', name: 'Deutsch' },
        { code: 'nl', name: 'Nederlands' },
        { code: 'pl', name: 'Polski' },
        { code: 'ru', name: 'Русский' },
        { code: 'tr', name: 'Türkçe' },
        { code: 'ar', name: 'العربية' },
        { code: 'zh', name: '中文' },
        { code: 'ja', name: '日本語' },
        { code: 'ko', name: '한국어' },
    ];

/**
 * Settings → Playback → subtitles: the preferred language and the look (size,
 * colour, background, position). The same preference the players' gear edits
 * (saved in this device's storage, shared by the web players and sent to
 * Media3 on the Android TV), so a change applies at once, without the save bar.
 */
export class SettingsSubtitlePrefs {
    readonly languages = SUBTITLE_LANGUAGES;
    readonly sizes = SUBTITLE_SIZE_PRESETS;
    readonly colors = SUBTITLE_COLOR_PRESETS;
    readonly backgrounds = SUBTITLE_BACKGROUND_PRESETS;
    readonly positions = SUBTITLE_POSITION_PRESETS;

    readonly language = signal(readStoredSubtitleLanguage());
    readonly style = signal<PlayerSubtitleStyle>(readStoredSubtitleStyle());

    setLanguage(code: string): void {
        persistSubtitleLanguage(code);
        this.language.set(readStoredSubtitleLanguage());
    }

    setSize(sizePercent: number): void {
        this.apply({ sizePercent });
    }

    setColor(color: string | null): void {
        this.apply({ color });
    }

    setBackground(background: SubtitleBackground): void {
        this.apply({ background });
    }

    setPosition(position: SubtitlePosition): void {
        this.apply({ position });
    }

    private apply(change: Partial<PlayerSubtitleStyle>): void {
        persistSubtitleStyle({ ...this.style(), ...change });
        this.style.set(readStoredSubtitleStyle());
    }
}
