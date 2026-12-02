import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
    TV_SHELL_RESUME_PLAYBACK_EVENT,
    TV_SHELL_STOP_PLAYBACK_EVENT,
    TvShellPlaybackStop,
} from './tv-shell-playback-stop';

@Component({
    selector: 'app-tv-shell-stop-host',
    template: '<video></video>',
})
class StopHostComponent {
    readonly key = signal('live:1');
    readonly stop = new TvShellPlaybackStop(this.key);
}

function stopFromInside(fixture: { nativeElement: HTMLElement }): void {
    fixture.nativeElement
        .querySelector('video')
        ?.dispatchEvent(
            new CustomEvent(TV_SHELL_STOP_PLAYBACK_EVENT, { bubbles: true })
        );
}

describe('TvShellPlaybackStop', () => {
    it('stops on the TV shell event from inside the player and resumes on the next OK', () => {
        const fixture = TestBed.createComponent(StopHostComponent);
        fixture.detectChanges();
        expect(fixture.componentInstance.stop.stopped()).toBe(false);

        stopFromInside(fixture);
        expect(fixture.componentInstance.stop.stopped()).toBe(true);

        window.dispatchEvent(new CustomEvent(TV_SHELL_RESUME_PLAYBACK_EVENT));
        expect(fixture.componentInstance.stop.stopped()).toBe(false);
    });

    it('lifts the stop when the player gets another stream', () => {
        const fixture = TestBed.createComponent(StopHostComponent);
        fixture.detectChanges();
        stopFromInside(fixture);
        expect(fixture.componentInstance.stop.stopped()).toBe(true);

        fixture.componentInstance.key.set('live:2');
        fixture.detectChanges();
        expect(fixture.componentInstance.stop.stopped()).toBe(false);
    });

    it('ignores a stop sent to another player', () => {
        const fixture = TestBed.createComponent(StopHostComponent);
        fixture.detectChanges();
        document.body.dispatchEvent(
            new CustomEvent(TV_SHELL_STOP_PLAYBACK_EVENT, { bubbles: true })
        );
        expect(fixture.componentInstance.stop.stopped()).toBe(false);
    });
});
