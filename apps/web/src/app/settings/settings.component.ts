import { Store } from '@ngrx/store';
import {
    PlaylistActions,
    selectPlaylistsLoadingFlag,
} from '@iptvnator/m3u-state';
import {
    Component,
    computed,
    effect,
    ElementRef,
    inject,
    OnDestroy,
    OnInit,
    signal,
    ViewEncapsulation,
    ChangeDetectionStrategy,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { ActivatedRoute, Router } from '@angular/router';
import { SettingsContextService } from '@iptvnator/workspace/shell/util/settings-context';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import {
    getAndroidSettingsControls,
    RuntimeCapabilitiesService,
    ServerStorageStatusService,
    SETTINGS_PROFILES_AVAILABLE,
    injectTranslationTick,
} from '@iptvnator/services';
import { VodSourceDiscoveryService } from '@iptvnator/portal/shared/data-access';
import {
    ELECTRON_BRIDGE_APP_UPDATE_STATUSES,
    Language,
    StreamFormat,
} from '@iptvnator/shared/interfaces';
import { map } from 'rxjs';
import { BUILD_COMMIT } from '../../environments/build-commit';
import { SettingsAboutSectionComponent } from './settings-about-section.component';
import { SettingsAndroidDeviceSectionComponent } from './settings-android-device-section.component';
import { SettingsAppUpdateFacade } from './settings-app-update.facade';
import { SettingsAutoSave } from './settings-auto-save';
import { SettingsBackupSectionComponent } from './settings-backup-section.component';
import { SETTINGS_RESTART_CONTROLS } from './settings-change-tracking';
import { SettingsDashboardSectionComponent } from './settings-dashboard-section.component';
import { SettingsEmbeddedMpvFacade } from './settings-embedded-mpv.facade';
import { SettingsEpgFacade } from './settings-epg.facade';
import { SettingsEpgSectionComponent } from './settings-epg-section.component';
import { SettingsFormFacade } from './settings-form.facade';
import { SettingsAppearanceSectionComponent } from './settings-appearance-section.component';
import { SettingsGeneralSectionComponent } from './settings-general-section.component';
import { SETTINGS_DEFAULT_SECTION, SettingsSection } from './settings.models';
import {
    buildSettingsPlayerOptions,
    buildSettingsSectionNavItems,
    SETTINGS_COVER_SIZE_OPTIONS,
    SETTINGS_EPG_VIEW_MODE_OPTIONS,
    SETTINGS_STARTUP_BEHAVIOR_OPTIONS,
    SETTINGS_STARTUP_WINDOW_MODE_OPTIONS,
    SETTINGS_UPDATE_CHANNEL_OPTIONS,
    SETTINGS_THEME_OPTIONS,
} from './settings-options';
import { SettingsParentalLockFacade } from './settings-parental-lock.facade';
import { SettingsProfilesSectionComponent } from './settings-profiles-section.component';
import { SettingsParentalLockSectionComponent } from './settings-parental-section.component';
import { SettingsPlaybackSectionComponent } from './settings-playback-section.component';
import { SettingsRemoteControlFacade } from './settings-remote-control.facade';
import { SettingsRemoteControlSectionComponent } from './settings-remote-control-section.component';
import { SettingsServerSectionComponent } from './settings-server-section.component';
import { SettingsSearchFacade } from './settings-search.facade';
import { SettingsSearchResultsComponent } from './settings-search-results.component';
import { SettingsTmdbSectionComponent } from './settings-tmdb-section.component';
import { SettingsLeaveConfirmation } from './settings-leave.guard';
import { waitForSettingsUiFeedbackFrame } from './settings-ui-feedback';
import { SettingsBackupFacade } from './settings-backup.facade';
import { SettingsPlaylistResetFacade } from './settings-playlist-reset.facade';
import { SettingsSnackbarService } from './settings-snackbar.service';

/**
 * Thin coordinator for the settings page. The behaviour of each section lives
 * in a dedicated facade the template binds to directly; what stays here is the
 * page-level wiring: environment capabilities, the `:section` route param that
 * selects which section page renders, and the save flow that spans several
 * facades. Settings save themselves (`SettingsAutoSave`).
 *
 * Routed as `/workspace/settings/:section`. Navigating between sections only
 * changes the param — the component instance (and with it the form) survives
 * until the user leaves settings entirely.
 */
@Component({
    templateUrl: './settings.component.html',
    styleUrls: ['./settings.component.scss'],
    host: {
        class: 'settings-page-host',
    },
    encapsulation: ViewEncapsulation.None,
    imports: [
        MatButtonModule,
        MatIconModule,
        ReactiveFormsModule,
        TranslateModule,
        SettingsAboutSectionComponent,
        SettingsAndroidDeviceSectionComponent,
        SettingsBackupSectionComponent,
        SettingsDashboardSectionComponent,
        SettingsEpgSectionComponent,
        SettingsGeneralSectionComponent,
        SettingsAppearanceSectionComponent,
        SettingsParentalLockSectionComponent,
        SettingsPlaybackSectionComponent,
        SettingsRemoteControlSectionComponent,
        SettingsSearchResultsComponent,
        SettingsProfilesSectionComponent,
        SettingsServerSectionComponent,
        SettingsTmdbSectionComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [
        SettingsAppUpdateFacade,
        SettingsAutoSave,
        SettingsBackupFacade,
        SettingsEmbeddedMpvFacade,
        SettingsEpgFacade,
        SettingsFormFacade,
        SettingsParentalLockFacade,
        SettingsPlaylistResetFacade,
        SettingsRemoteControlFacade,
        SettingsSearchFacade,
        SettingsSnackbarService,
    ],
})
export class SettingsComponent
    implements OnInit, OnDestroy, SettingsLeaveConfirmation
{
    readonly appUpdate = inject(SettingsAppUpdateFacade);
    readonly autoSave = inject(SettingsAutoSave);
    readonly backup = inject(SettingsBackupFacade);
    readonly embeddedMpv = inject(SettingsEmbeddedMpvFacade);
    readonly epg = inject(SettingsEpgFacade);
    private readonly libraryStore = inject(Store);
    readonly libraryReady = this.libraryStore.selectSignal(
        selectPlaylistsLoadingFlag
    );
    retryLibrary(): void {
        this.libraryStore.dispatch(PlaylistActions.loadPlaylists());
    }

    readonly form = inject(SettingsFormFacade);
    readonly parentalLock = inject(SettingsParentalLockFacade);
    readonly playlistReset = inject(SettingsPlaylistResetFacade);
    readonly remoteControl = inject(SettingsRemoteControlFacade);
    readonly search = inject(SettingsSearchFacade);

    private readonly settingsCtx = inject(SettingsContextService);
    private readonly settingsSnackbar = inject(SettingsSnackbarService);
    private readonly runtime = inject(RuntimeCapabilitiesService);
    private readonly vodSourceDiscovery = inject(VodSourceDiscoveryService);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly translate = inject(TranslateService);
    private readonly hostElement = inject(ElementRef<HTMLElement>);

    /** List with available languages as enum */
    readonly languageEnum = Language;

    /** List with allowed formats as enum */
    readonly streamFormatEnum = StreamFormat;

    /** Flag that indicates whether the app runs in electron environment */
    readonly isDesktop = this.runtime.isElectron;
    protected readonly androidSettingsControls = getAndroidSettingsControls();
    readonly isPwa = this.runtime.isPwa;
    readonly supportsDesktopFileSave = this.runtime.supportsDesktopFileSave;
    readonly supportsEpg = this.form.supportsEpg;
    readonly supportsManagedExternalPlayers =
        this.runtime.supportsManagedExternalPlayers;
    readonly supportsExternalPlayerPathSettings =
        this.runtime.supportsExternalPlayerPathSettings;
    readonly supportsVodMultiSource = this.vodSourceDiscovery.isAvailable;
    readonly supportsRemoteControl = this.runtime.supportsRemoteControl;
    readonly supportsServerStorage = inject(
        ServerStorageStatusService
    ).isActive();
    readonly supportsStartupWindowMode = this.runtime.supportsStartupWindowMode;
    readonly supportsPortalConnectivityGuard =
        this.runtime.supportsPortalConnectivityGuard;

    /** Settings form object */
    readonly settingsForm = this.form.form;

    /** Set once the form is hydrated, so form-dependent rows can render. */
    private readonly formReady = signal(false);

    /** Player options */
    readonly players = computed(() =>
        buildSettingsPlayerOptions({
            supportsEmbeddedMpv: this.embeddedMpv.supported(),
            supportsManagedExternalPlayers: this.supportsManagedExternalPlayers,
        })
    );

    /** Git commit the app was built from (CI builds only) */
    readonly buildCommit = BUILD_COMMIT;

    /** Re-reads translated text after a language switch */
    private readonly languageTick = injectTranslationTick();

    /** Rows whose saved change waits for a restart, as one readable list */
    readonly restartPendingLabels = computed(() => {
        this.languageTick();
        return this.form
            .restartPendingControls()
            .map((control) =>
                this.translate.instant(SETTINGS_RESTART_CONTROLS[control])
            )
            .join(', ');
    });

    readonly themeOptions = SETTINGS_THEME_OPTIONS;
    readonly coverSizeOptions = SETTINGS_COVER_SIZE_OPTIONS;
    readonly startupBehaviorOptions = SETTINGS_STARTUP_BEHAVIOR_OPTIONS;
    readonly startupWindowModeOptions = SETTINGS_STARTUP_WINDOW_MODE_OPTIONS;
    readonly updateChannelOptions = SETTINGS_UPDATE_CHANNEL_OPTIONS;
    readonly epgViewModeOptions = SETTINGS_EPG_VIEW_MODE_OPTIONS;

    private readonly supportsProfiles = inject(SETTINGS_PROFILES_AVAILABLE);
    readonly sectionNavItems = computed<SettingsSection[]>(() =>
        buildSettingsSectionNavItems({
            supportsEpg: this.form.supportsEpgDisplay,
            supportsRemoteControl: this.supportsRemoteControl,
            supportsServerStorage: this.supportsServerStorage,
            supportsAndroidSettings: !!this.androidSettingsControls,
            supportsProfiles: this.supportsProfiles(),
        })
    );
    get sectionNav(): SettingsSection[] {
        return this.sectionNavItems().filter((section) => section.visible);
    }

    private readonly sectionParam = toSignal(
        this.route.paramMap.pipe(map((params) => params.get('section'))),
        { initialValue: null }
    );

    /**
     * Section page currently rendered. Unknown or capability-gated params
     * fall back to the default section while the redirect effect below
     * rewrites the URL to match.
     */
    readonly activeSection = computed(() => {
        const section = this.sectionParam();
        return section && this.isNavigableSection(section)
            ? section
            : SETTINGS_DEFAULT_SECTION;
    });

    constructor() {
        // A stale or hand-typed URL (`/settings/epg` in a runtime without
        // EPG support, `/settings/nonsense`) must not leave the address bar
        // lying about what is on screen.
        effect(() => {
            // Sections that appear later (Profiles) join the navigation.
            if (this.formReady()) this.settingsCtx.setSections(this.sectionNav);
            const section = this.sectionParam();
            if (section && !this.isNavigableSection(section)) {
                void this.router.navigate(
                    ['/workspace/settings', SETTINGS_DEFAULT_SECTION],
                    { replaceUrl: true }
                );
            }
        });


        // Section pages share one scroll container (`main.workspace-content`);
        // without this, opening a long section, scrolling, and switching to a
        // short one strands the viewport past the new page's content. Instant
        // on purpose — this is navigation, not an animated transition.
        effect(() => {
            this.activeSection();
            this.search.isSearching();
            this.hostElement.nativeElement
                .closest('main.workspace-content')
                ?.scrollTo({ top: 0 });
        });

        this.search.bindReveal({
            activeSection: this.activeSection,
            ready: this.formReady.asReadonly(),
        });

        // The frame-copy opt-in may not be what the engine runs (it was not
        // available at launch): the restart notice compares against that.
        effect(() => {
            if (this.embeddedMpv.support()) {
                this.form.setRunningValue(
                    'embeddedMpvFrameCopy',
                    this.embeddedMpv.frameCopyActive()
                );
            }
        });
        // The navigation shows the installed version (with an update badge)
        // beside About.
        effect(() => {
            const status = this.appUpdate.status()?.status;
            this.settingsCtx.setVersion(this.appUpdate.version() || null);
            this.settingsCtx.setUpdateAvailable(
                status === ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Available ||
                    status === ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Downloaded
            );
        });
    }

    /**
     * Reads the config object from the browsers
     * storage (indexed db)
     */
    async ngOnInit(): Promise<void> {
        // Wait for settings to load before setting the form
        await this.form.loadSettings();
        this.form.hydrateFromStore();
        this.form.bindDashboardControlsEnabledState();
        this.formReady.set(true);
        this.autoSave.start((accept) => this.persistSettings(accept));
        void this.embeddedMpv.load();
        this.appUpdate.init();
        void this.remoteControl.fetchLocalIpAddresses();
    }

    ngOnDestroy(): void {
        this.appUpdate.dispose();
        this.settingsCtx.reset();
    }

    /** Switches section page in place, like the sidebar links do */
    openSection(sectionId: string): void {
        void this.router.navigate(['/workspace/settings', sectionId], {
            replaceUrl: true,
        });
    }

    /** Picks a recording folder in the desktop shell and stages it in the form */
    async selectRecordingFolder(): Promise<void> {
        const folder = await this.embeddedMpv.selectRecordingFolder();

        if (folder) {
            this.form.setRecordingFolder(folder);
            // Picked, not typed: written like a finished field.
            this.autoSave.commitTyped();
        }
    }

    /**
     * Saves every valid edit now, without waiting for its field to be left
     * (About's "save and check for updates").
     */
    onSubmit(): void {
        void this.persistSettings();
    }

    /**
     * Exit gate for `settingsLeaveGuard`: everything else is saved already;
     * only unfinished guide rows are settled on the way out.
     */
    confirmLeave(): Promise<boolean> {
        return this.epg.settleUnfinishedSources(() => {
            if (this.activeSection() !== 'epg') this.openSection('epg');
        });
    }

    /**
     * @param accept limits the write to these changed paths (auto-save)
     * @returns whether saved/applied settings include every current edit
     */
    private async persistSettings(
        accept?: (path: string) => boolean
    ): Promise<boolean> {
        try {
            await this.form.save(
                (paths) => this.applyChangedSettings(paths),
                accept
            );
            return this.settingsForm.pristine;
        } catch (error) {
            this.settingsSnackbar.saveFailure(error);
            return false;
        }
    }

    /**
     * Applies the changed settings to the app. Settings save themselves, so a
     * success says nothing (only a failure does), and the guide is fetched
     * again only when its sources or the guide switch were in the write.
     */
    applyChangedSettings(paths?: readonly string[]): void {
        this.form.applySavedSettings();
        if (
            !paths ||
            paths.some((path) => path === 'epgUrl' || path === 'epgEnabled')
        ) {
            this.epg.fetchConfiguredEpg();
        }
    }

    async exportData(): Promise<void> {
        if (this.playlistReset.isRemovingAllPlaylists()) return;
        await this.backup.exportData(waitForSettingsUiFeedbackFrame);
    }

    importData(): void {
        if (this.playlistReset.isRemovingAllPlaylists()) return;
        this.backup.importData(() => this.form.syncWithStore());
    }

    removeAll(): void {
        if (this.backup.isBusy()) return;
        this.playlistReset.confirmAndRemoveAll(waitForSettingsUiFeedbackFrame);
    }

    private isNavigableSection(sectionId: string): boolean {
        return this.sectionNav.some((section) => section.id === sectionId);
    }
}
