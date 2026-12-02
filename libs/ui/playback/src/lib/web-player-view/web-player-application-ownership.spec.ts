import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { VideoPlayer } from '@iptvnator/shared/interfaces';
import type { PlaybackBinding } from './playback-recovery-session';
import {
    TV_SHELL_RESUME_PLAYBACK_EVENT,
    TV_SHELL_STOP_PLAYBACK_EVENT,
} from './tv-shell-playback-stop';
import { createWebPlayerApplicationOwnership } from './web-player-application-ownership';

const binding: PlaybackBinding = { generation: 1, target: 'videojs' as never };

@Component({
    selector: 'app-ownership-host',
    template: '<video></video>',
})
class OwnershipHostComponent {
    readonly token = signal(Symbol('application'));
    readonly sourceRevision = signal(Symbol('source'));
    readonly binding = signal<PlaybackBinding | null>(binding);
    readonly selectedPlayer = signal(VideoPlayer.VideoJs);
    readonly isLive = signal(true);
    readonly renderable = signal(true);
    readonly suspended = signal(false);
    readonly sessionKey = signal('live:1');
    readonly handoffOwns = jest.fn(() => true);
    readonly ownership = createWebPlayerApplicationOwnership({
        sourceRevision: this.sourceRevision,
        token: this.token,
        binding: this.binding,
        selectedPlayer: this.selectedPlayer,
        isLive: this.isLive,
        renderable: this.renderable,
        suspended: this.suspended,
        sessionKey: this.sessionKey,
        handoff: { owns: this.handoffOwns },
    });
}

function setup() {
    const fixture = TestBed.createComponent(OwnershipHostComponent);
    fixture.detectChanges();
    return { fixture, host: fixture.componentInstance };
}

function stopFromInside(fixture: { nativeElement: HTMLElement }): void {
    fixture.nativeElement
        .querySelector('video')
        ?.dispatchEvent(
            new CustomEvent(TV_SHELL_STOP_PLAYBACK_EVENT, { bubbles: true })
        );
}

describe('createWebPlayerApplicationOwnership', () => {
    it('renders the bound engine and owns it while nothing suspends it', () => {
        const { host } = setup();
        const [rendered] = host.ownership.rendered();

        expect(rendered).toMatchObject({
            binding,
            embeddedMpv: false,
            isLive: true,
        });
        expect(host.ownership.owns(rendered)).toBe(true);
    });

    it('renders nothing while the native player has the stream', () => {
        const { host } = setup();
        const [rendered] = host.ownership.rendered();

        host.suspended.set(true);

        expect(host.ownership.rendered()).toEqual([]);
        expect(host.ownership.owns(rendered)).toBe(false);
    });

    it('removes the engine when the TV shell stops a live channel, so its stream closes', () => {
        const { fixture, host } = setup();
        const [rendered] = host.ownership.rendered();

        stopFromInside(fixture);

        expect(host.ownership.rendered()).toEqual([]);
        expect(host.ownership.owns(rendered)).toBe(false);
    });

    it('renders the engine again on the next OK on that channel', () => {
        const { fixture, host } = setup();
        stopFromInside(fixture);

        window.dispatchEvent(new CustomEvent(TV_SHELL_RESUME_PLAYBACK_EVENT));

        expect(host.ownership.rendered()).toHaveLength(1);
    });

    it('renders the engine again for another stream', () => {
        const { fixture, host } = setup();
        stopFromInside(fixture);

        host.sessionKey.set('live:2');
        fixture.detectChanges();

        expect(host.ownership.rendered()).toHaveLength(1);
    });
});
