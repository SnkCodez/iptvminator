import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { DialogShellComponent } from '@iptvnator/ui/components';

@Component({
    imports: [DialogShellComponent, TranslateModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <app-dialog-shell
            icon="dns"
            [heading]="'SOURCE_SYNC.ABOUT_TITLE' | translate"
            [subtitle]="'DIALOGS.SERVER_SYNC_ABOUT' | translate"
            [bodyFocusable]="true"
        >
            <div class="server-about">
                <p>{{ 'SOURCE_SYNC.ABOUT_PURPOSE' | translate }}</p>
                <p>{{ 'SOURCE_SYNC.ABOUT_PRIVACY' | translate }}</p>

                <section>
                    <h3>{{ 'HOSTED_SERVER.TITLE' | translate }}</h3>
                    <p>{{ 'SOURCE_SYNC.ABOUT_DESKTOP' | translate }}</p>
                </section>

                <section>
                    <h3>
                        {{ 'SOURCE_SYNC.ABOUT_SEPARATE_TITLE' | translate }}
                    </h3>
                    <p>{{ 'SOURCE_SYNC.ABOUT_SEPARATE' | translate }}</p>
                </section>
            </div>
        </app-dialog-shell>
    `,
    styles: `
        .server-about {
            display: grid;
            gap: 16px;
            font-size: 13.5px;
            line-height: 1.5;
            overflow-wrap: anywhere;
        }

        section {
            display: grid;
            justify-items: start;
            gap: 4px;
            border-block-start: 1px solid var(--app-widget-border);
            padding-block-start: 12px;
        }

        h3,
        p {
            margin: 0;
        }

        h3 {
            color: var(--app-heading-color);
            font-size: 14px;
            font-weight: 600;
        }
    `,
})
export class SettingsServerAboutDialogComponent {}
