import {
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslatePipe } from '@ngx-translate/core';
import { SettingsStore } from '@iptvnator/services';
import { normalizeSplashScene } from '@iptvnator/shared/interfaces';
import { WorkspaceShellXtreamImportService } from '../../services/workspace-shell-xtream-import.service';

/**
 * The sync scene: the start screen's Day or Night scene, full screen, with the
 * sync's phase, detail and progress in a box drawn in the theme's colours
 * (docs/architecture/workspace-shell.md#sync-scene). Loaded only when a sync
 * shows it (`@defer` in the workspace shell).
 */
@Component({
    selector: 'app-workspace-shell-import-overlay',
    imports: [MatButtonModule, TranslatePipe],
    templateUrl: './workspace-shell-import-overlay.component.html',
    styleUrl: './workspace-shell-import-overlay.component.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceShellImportOverlayComponent {
    protected readonly xtreamImport = inject(WorkspaceShellXtreamImportService);
    private readonly settings = inject(SettingsStore);

    protected readonly scene = computed(() =>
        normalizeSplashScene(this.settings.splashScene?.())
    );
    /**
     * The start screen's pictures, relative to the page as in index.html
     * (Electron opens it from a file); the browser already holds them from
     * the start. `#s` is the still frame for reduced motion.
     */
    protected readonly sceneUrl = computed(
        () => `url(assets/splash/splash-${this.scene()}.svg)`
    );
    protected readonly stillUrl = computed(
        () => `url(assets/splash/splash-${this.scene()}.svg#s)`
    );
    /** Percent done, or null while the total is unknown. */
    protected readonly percent = computed(() => {
        const current = this.xtreamImport.xtreamActiveImportCount();
        const total = this.xtreamImport.xtreamActiveItemsToImport();
        return current !== 0 && total !== 0
            ? Math.min(100, Math.round((current / total) * 100))
            : null;
    });

    onCancel(): void {
        this.xtreamImport.cancelXtreamImport();
    }
}
