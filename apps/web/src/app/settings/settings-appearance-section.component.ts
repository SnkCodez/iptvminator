import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    input,
    output,
    ViewEncapsulation,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { provideFormFieldDefaults } from '@iptvnator/ui/components/form-field-defaults';
import { MatIconModule } from '@angular/material/icon';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { TranslateModule } from '@ngx-translate/core';
import {
    CoverSize,
    resolveThemeAccentHex,
    Theme,
    THEME_PRESETS,
    ThemeAccent,
    ThemeMode,
    themePresetAllowsAccent,
} from '@iptvnator/shared/interfaces';
import {
    RadioGroupDirective,
    RadioOptionDirective,
} from '@iptvnator/ui/components/radio-group';
import { startWith, switchMap } from 'rxjs';
import { SettingsService } from '../services/settings.service';
import {
    deriveThemeAccentTokens,
    readThemeAccentSurfaces,
} from '../services/theme-accent-tokens';
import {
    SETTINGS_SPLASH_SCENE_OPTIONS,
    SETTINGS_THEME_ACCENT_OPTIONS,
} from './settings-options';
import { CoverSizeOption, ThemeOption } from './settings.models';
import { markSectionForCheckOnFormEvents } from './settings-section-form-render';
import { copySplashSceneForNextStart } from '../app-splash-scene';

@Component({
    selector: 'app-settings-appearance-section',
    providers: [provideFormFieldDefaults()],
    imports: [
        ReactiveFormsModule,
        MatFormFieldModule,
        MatIconModule,
        MatSelectModule,
        MatSlideToggleModule,
        TranslateModule,
        RadioGroupDirective,
        RadioOptionDirective,
    ],
    templateUrl: './settings-appearance-section.component.html',
    styleUrls: ['./_theme-picker.scss'],
    encapsulation: ViewEncapsulation.None,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class SettingsAppearanceSectionComponent {
    readonly form = input.required<FormGroup>();
    readonly themeOptions = input.required<ThemeOption[]>();
    readonly coverSizeOptions = input.required<CoverSizeOption[]>();
    readonly selectTheme = output<Theme>();
    readonly selectSystemTheme = output<{ mode: ThemeMode; theme: Theme }>();
    readonly selectThemeAccent = output<ThemeAccent | null>();
    readonly selectCoverSize = output<CoverSize>();

    readonly systemTheme = Theme.SystemTheme;
    readonly splashSceneOptions = SETTINGS_SPLASH_SCENE_OPTIONS;

    /** The presets System can show in each device mode. */
    readonly systemPairRows = computed(() =>
        (['light', 'dark'] as const).map((mode) => ({
            mode,
            control: mode === 'dark' ? 'systemDarkTheme' : 'systemLightTheme',
            labelKey:
                mode === 'dark'
                    ? 'THEMES.SYSTEM_DARK_PAIR'
                    : 'THEMES.SYSTEM_LIGHT_PAIR',
            options: this.themeOptions().filter(
                (option) =>
                    THEME_PRESETS.find((preset) => preset.id === option.presetId)
                        ?.mode === mode
            ),
        }))
    );

    private readonly settingsService = inject(SettingsService);
    readonly appliedThemePresetId = this.settingsService.appliedThemePresetId;

    /** The step B presets bring their own accents: no chosen accent row. */
    readonly showsChosenAccent = computed(() =>
        themePresetAllowsAccent(this.appliedThemePresetId())
    );

    private readonly formValue = toSignal(
        toObservable(this.form).pipe(
            switchMap((form) => form.valueChanges.pipe(startWith(form.value)))
        ),
        { initialValue: null }
    );

    private readonly selectedAccent = computed(
        () => (this.formValue()?.themeAccent ?? null) as ThemeAccent | null
    );

    /**
     * A line under the picker for the chosen theme, when it has one. The
     * chosen value, not the theme on screen: System showing Blaugrana as its
     * dark pair is still System.
     */
    readonly themeDescriptionKey = computed(() =>
        this.formValue()?.theme === Theme.BlaugranaTheme
            ? 'THEMES.BLAUGRANA_THEME_DESCRIPTION'
            : null
    );

    /**
     * Each swatch in the colour the accent takes on the theme on screen, so
     * the row previews what selecting it does (darker on light themes).
     */
    readonly accentSwatches = computed(() => {
        this.appliedThemePresetId();
        const selected = this.selectedAccent();
        const surfaces = readThemeAccentSurfaces(
            getComputedStyle(document.body)
        );
        return SETTINGS_THEME_ACCENT_OPTIONS.map((option) => {
            const hex = resolveThemeAccentHex(option.value);
            return {
                ...option,
                id: option.value ?? 'theme',
                selected: option.value === selected,
                color:
                    hex && surfaces
                        ? (deriveThemeAccentTokens(hex, surfaces)[
                              '--app-selection-color'
                          ] ?? hex)
                        : hex,
            };
        });
    });

    readonly selectedAccentLabelKey = computed(
        () =>
            this.accentSwatches().find((swatch) => swatch.selected)
                ?.labelKey ?? ''
    );

    constructor() {
        markSectionForCheckOnFormEvents(this.form);
        copySplashSceneForNextStart();
    }
}
