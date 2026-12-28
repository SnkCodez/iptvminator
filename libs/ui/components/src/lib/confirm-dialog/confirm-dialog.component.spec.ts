import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { TranslateModule } from '@ngx-translate/core';
import { ConfirmDialogComponent } from './confirm-dialog.component';

describe('ConfirmDialogComponent actions', () => {
    it.each([false, true])(
        'keeps the action in place only when requested: %s',
        async (keepOpenOnConfirm) => {
            const onConfirm = jest.fn();
            const close = jest.fn();
            await TestBed.configureTestingModule({
                imports: [
                    ConfirmDialogComponent,
                    NoopAnimationsModule,
                    TranslateModule.forRoot(),
                ],
                providers: [
                    {
                        provide: MAT_DIALOG_DATA,
                        useValue: {
                            title: 'Recovery',
                            subtitle: 'A file needs attention',
                            message: '/saved/entry',
                            confirmLabel: 'Copy',
                            cancelLabel: 'Close',
                            keepOpenOnConfirm,
                            onConfirm,
                        },
                    },
                    { provide: MatDialogRef, useValue: { close } },
                ],
            }).compileComponents();
            const fixture = TestBed.createComponent(ConfirmDialogComponent);
            fixture.detectChanges();
            const buttons = fixture.nativeElement.querySelectorAll(
                'button'
            ) as NodeListOf<HTMLButtonElement>;
            buttons[1].click();
            if (keepOpenOnConfirm) {
                expect(onConfirm).toHaveBeenCalledTimes(1);
                expect(close).not.toHaveBeenCalled();
                expect(fixture.nativeElement.textContent).toContain(
                    '/saved/entry'
                );
            } else {
                expect(onConfirm).not.toHaveBeenCalled();
                expect(close).toHaveBeenCalledWith(true);
            }
            buttons[0].click();
            expect(close).toHaveBeenCalled();
        }
    );
});

describe('ConfirmDialogComponent labels and tone', () => {
    async function render(data: Record<string, unknown>) {
        await TestBed.configureTestingModule({
            imports: [
                ConfirmDialogComponent,
                NoopAnimationsModule,
                TranslateModule.forRoot(),
            ],
            providers: [
                {
                    provide: MAT_DIALOG_DATA,
                    useValue: {
                        title: 'Remove playlist',
                        subtitle: 'Living room · Xtream account',
                        message: 'Delete it?',
                        confirmLabel: 'Remove playlist',
                        onConfirm: jest.fn(),
                        ...data,
                    },
                },
                { provide: MatDialogRef, useValue: { close: jest.fn() } },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(ConfirmDialogComponent);
        fixture.detectChanges();
        const buttons = fixture.nativeElement.querySelectorAll(
            'button'
        ) as NodeListOf<HTMLButtonElement>;
        return {
            cancel: buttons[0],
            confirm: buttons[1],
            root: fixture.nativeElement as HTMLElement,
        };
    }

    it('heads the question with an icon, the title and the subtitle', async () => {
        const { root } = await render({});

        expect(
            root.querySelector('.app-dialog__icon')?.textContent?.trim()
        ).toBe('help_outline');
        expect(
            root.querySelector('.app-dialog__subtitle')?.textContent?.trim()
        ).toBe('Living room · Xtream account');
        expect(root.querySelector('.app-dialog__body')?.textContent).toContain(
            'Delete it?'
        );
    });

    it('names the action instead of answering "Yes", and cancels by default', async () => {
        const { cancel, confirm } = await render({});

        expect(confirm.textContent?.trim()).toBe('Remove playlist');
        // No translations are loaded, so the key is the rendered text.
        expect(cancel.textContent?.trim()).toBe('CANCEL');
        expect(confirm.classList).not.toContain('app-destructive-button');
    });

    it('starts focused on Cancel unless the action is asked for', async () => {
        const safe = await render({});
        expect(safe.cancel.hasAttribute('cdkFocusInitial')).toBe(true);
        expect(safe.confirm.hasAttribute('cdkFocusInitial')).toBe(false);

        TestBed.resetTestingModule();
        const action = await render({ initialFocus: 'confirm' });
        expect(action.cancel.hasAttribute('cdkFocusInitial')).toBe(false);
        expect(action.confirm.hasAttribute('cdkFocusInitial')).toBe(true);
    });

    function press(button: HTMLButtonElement, key: string): KeyboardEvent {
        const event = new KeyboardEvent('keydown', {
            key,
            bubbles: true,
            cancelable: true,
        });
        button.dispatchEvent(event);
        return event;
    }

    it('moves between the two actions with the arrows when asked', async () => {
        const { cancel, confirm, root } = await render({ arrowKeys: true });
        document.body.appendChild(root);
        confirm.focus();

        for (const key of ['ArrowLeft', 'ArrowUp']) {
            expect(press(confirm, key).defaultPrevented).toBe(true);
            expect(document.activeElement).toBe(cancel);
            confirm.focus();
        }
        expect(press(cancel, 'ArrowRight').defaultPrevented).toBe(true);
        expect(document.activeElement).toBe(confirm);
        press(confirm, 'ArrowDown');
        expect(document.activeElement).toBe(cancel);
        root.remove();
    });

    it('leaves the arrows alone by default', async () => {
        const { confirm, root } = await render({});
        document.body.appendChild(root);
        confirm.focus();

        expect(press(confirm, 'ArrowLeft').defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(confirm);
        root.remove();
    });

    it('styles destructive confirmations as destructive', async () => {
        const { confirm, root } = await render({ tone: 'destructive' });

        expect(confirm.classList).toContain('app-destructive-button');
        expect(
            root.querySelector('.app-dialog__icon--warn')?.textContent?.trim()
        ).toBe('warning');
    });
});
