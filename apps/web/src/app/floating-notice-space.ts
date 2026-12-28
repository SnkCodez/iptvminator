/** Room the page leaves at its end so a floating notice never covers it. */
export const FLOATING_NOTICE_SPACE = '--app-floating-notice-space';

/** Gap between the page's last card and the notice above it. */
const GAP_PX = 16;

const NOTICE_SELECTOR =
    '.app-update-notification, .app-update-notification-unavailable';

/**
 * Watches the floating update notice inside `host` (the desktop card, the
 * browser one, or the notice standing in for a card that failed to load)
 * and publishes, on the root element, how much of the window's bottom it
 * takes: from its top edge down, plus a gap. Pages pad their end by that
 * much (`var(--app-floating-notice-space, 0px)`), so scrolled to the end,
 * their last button sits above the notice. No notice, no room.
 */
export class FloatingNoticeSpace {
    private mutations: MutationObserver | null = null;
    private overlays: MutationObserver | null = null;
    private resize: ResizeObserver | null = null;
    private notice: HTMLElement | null = null;
    private overlayContainer: Element | null = null;

    constructor(private readonly document: Document) {}

    start(host: HTMLElement): void {
        const view = this.document.defaultView;
        if (!view?.MutationObserver || !view.ResizeObserver) return;
        this.resize = new view.ResizeObserver(() => this.publish());
        this.mutations = new view.MutationObserver(() => this.follow(host));
        this.mutations.observe(host, { childList: true, subtree: true });
        // A toast raises the browser's notice without resizing it (see
        // `--pwa-update-bottom-clearance` in styles.scss): measure again
        // when one comes or goes. Toasts live in the overlay container.
        this.overlays = new view.MutationObserver(() => {
            this.watchOverlays();
            this.publish();
        });
        this.watchOverlays();
        this.follow(host);
    }

    stop(): void {
        this.mutations?.disconnect();
        this.overlays?.disconnect();
        this.resize?.disconnect();
        this.mutations = this.overlays = this.resize = null;
        this.notice = this.overlayContainer = null;
        this.root().style.removeProperty(FLOATING_NOTICE_SPACE);
    }

    /** The body's children, and the overlay container once it exists. */
    private watchOverlays(): void {
        const container = this.document.querySelector('.cdk-overlay-container');
        if (this.overlayContainer && container === this.overlayContainer) {
            return;
        }
        this.overlays?.disconnect();
        this.overlays?.observe(this.document.body, { childList: true });
        this.overlayContainer = container;
        if (container) {
            this.overlays?.observe(container, {
                childList: true,
                subtree: true,
            });
        }
    }

    private follow(host: HTMLElement): void {
        const notice = host.querySelector<HTMLElement>(NOTICE_SELECTOR);
        if (notice === this.notice) return;
        if (this.notice) this.resize?.unobserve(this.notice);
        this.notice = notice;
        if (notice) this.resize?.observe(notice);
        else this.root().style.removeProperty(FLOATING_NOTICE_SPACE);
    }

    private publish(): void {
        const view = this.document.defaultView;
        if (!this.notice?.isConnected || !view) return;
        const top = this.notice.getBoundingClientRect().top;
        const space = Math.max(0, Math.ceil(view.innerHeight - top + GAP_PX));
        // Spelled out: `styles:theme-references` finds the declaration here.
        this.root().style.setProperty(
            '--app-floating-notice-space',
            `${space}px`
        );
    }

    private root(): HTMLElement {
        return this.document.documentElement;
    }
}
