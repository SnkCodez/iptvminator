import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { TranslateModule } from '@ngx-translate/core';
import {
    DialogFooterDirective,
    DialogShellComponent,
} from '@iptvnator/ui/dialog';

/**
 * `destructive` renders the confirm action with the app-wide error styling
 * (`.app-destructive-button`). Use it whenever confirming removes or discards
 * user data; Material's `warn` color input has no effect with the M3 theme.
 */
export type ConfirmDialogTone = 'default' | 'destructive';

export interface ConfirmDialogData {
    title: string;
    /**
     * One short phrase under the title: what the action touches (a source
     * name, a host) or its effect. The message below explains the rest.
     */
    subtitle: string;
    message: string;
    width?: string;
    /**
     * Translated verb that names the action ("Remove playlist", "Clear").
     * Required so a confirmation never falls back to an ambiguous "Yes".
     */
    confirmLabel: string;
    /** Translated dismiss label; defaults to "Cancel". */
    cancelLabel?: string;
    tone?: ConfirmDialogTone;
    /** Run the action in the dialog; only Close/backdrop/Escape dismiss it. */
    keepOpenOnConfirm?: boolean;
    /**
     * Which action starts focused; defaults to the safe Cancel. `confirm`
     * suits a question whose usual answer is the action itself.
     */
    initialFocus?: 'cancel' | 'confirm';
    /** The arrow keys move between the two actions (keyboard and remote). */
    arrowKeys?: boolean;
    onConfirm: () => void;
    /** Runs when the dialog closes without confirming (Cancel, Esc). */
    onDismiss?: () => void;
}

const ACTION_ARROW_KEYS = new Set([
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
]);

@Component({
    imports: [
        DialogFooterDirective,
        DialogShellComponent,
        MatButtonModule,
        MatDialogModule,
        TranslateModule,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <app-dialog-shell
            [icon]="isDestructive ? 'warning' : 'help_outline'"
            [heading]="dialogData.title"
            [subtitle]="dialogData.subtitle"
            [iconTone]="isDestructive ? 'warn' : 'default'"
        >
            {{ dialogData.message }}
            <div appDialogFooter (keydown)="moveBetweenActions($event)">
                <button
                    mat-button
                    mat-dialog-close
                    data-test-id="confirm-dialog-cancel"
                    [attr.cdkFocusInitial]="focusConfirm ? null : ''"
                >
                    {{ dialogData.cancelLabel || ('CANCEL' | translate) }}
                </button>
                @if (dialogData.keepOpenOnConfirm) {
                    <button
                        mat-flat-button
                        data-test-id="confirm-dialog-confirm"
                        [class.app-destructive-button]="isDestructive"
                        [attr.cdkFocusInitial]="focusConfirm ? '' : null"
                        (click)="dialogData.onConfirm()"
                    >
                        {{ dialogData.confirmLabel }}
                    </button>
                } @else {
                    <button
                        mat-flat-button
                        data-test-id="confirm-dialog-confirm"
                        [class.app-destructive-button]="isDestructive"
                        [attr.cdkFocusInitial]="focusConfirm ? '' : null"
                        [mat-dialog-close]="true"
                    >
                        {{ dialogData.confirmLabel }}
                    </button>
                }
            </div>
        </app-dialog-shell>
    `,
})
export class ConfirmDialogComponent {
    readonly dialogData!: ConfirmDialogData;
    readonly data = inject<ConfirmDialogData>(MAT_DIALOG_DATA);

    constructor() {
        this.dialogData = this.data;
    }

    get isDestructive(): boolean {
        return this.dialogData.tone === 'destructive';
    }

    get focusConfirm(): boolean {
        return this.dialogData.initialFocus === 'confirm';
    }

    /** With `arrowKeys`, any arrow moves the focus to the other action. */
    moveBetweenActions(event: KeyboardEvent): void {
        if (
            !this.dialogData.arrowKeys ||
            event.defaultPrevented ||
            !ACTION_ARROW_KEYS.has(event.key)
        ) {
            return;
        }
        const footer = event.currentTarget as HTMLElement;
        const actions = Array.from(footer.querySelectorAll('button'));
        const current = actions.indexOf(event.target as HTMLButtonElement);
        if (current === -1 || actions.length < 2) return;
        event.preventDefault();
        const step =
            event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
        const next = (current + step + actions.length) % actions.length;
        actions[next].focus();
    }
}
