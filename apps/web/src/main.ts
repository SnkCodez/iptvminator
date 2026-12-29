import { bootstrapApplication } from '@angular/platform-browser';
import { resolveRestoredRendererRoute } from '@iptvnator/shared/interfaces';
import { registerAppDateLocale } from './app/app-date-locales';
import { AppComponent } from './app/app.component';
import { appConfig, getInitialLanguage } from './app/app.config';
import { prepareSourceConnection } from '@iptvnator/services/source-sync/connection';
import { preparePlayerLoading } from './player-loading-rollback';

// Start screen stages (index.html shows each one's message and battery):
// 1 the app code runs, 2 Angular starts.
// docs/architecture/workspace-shell.md#start-screen
const splash = () => document.getElementById('initial-splash');
const splashStage = (stage: number) =>
    splash()?.setAttribute('data-st', String(stage));
splashStage(1);

const restoredHref = resolveRestoredRendererRoute(
    window.location.href,
    document.baseURI
);
// Collection recovery is needed only on a reload, after the lazy view was open.
const rendererRecovery =
    restoredHref === null
        ? undefined
        : import('./renderer-reload').then(({ prepareRendererReload }) =>
              prepareRendererReload(window, restoredHref)
          );

// Angular ships only English locale data; the preferred language's data is a
// lazy chunk. It is awaited before bootstrapping because the first route
// renders dates with that locale, and a locale without data throws. English
// (the default) resolves immediately.
Promise.all([
    preparePlayerLoading(),
    rendererRecovery,
    registerAppDateLocale(getInitialLanguage()),
    prepareSourceConnection(window.__IPTVNATOR_CONFIG__?.BACKEND_URL),
])
    .then(() => {
        splashStage(2);
        return bootstrapApplication(AppComponent, appConfig);
    })
    .then(() => {
        // The start screen is rendered eagerly by index.html so the user sees
        // something immediately. Once Angular is bootstrapped, AppComponent
        // has rendered and the start screen goes in the next frame, before
        // that frame paints (no flash of empty background). There is no
        // «ready» stage or fade: it would never paint, or would hide the
        // first cards longer.
        requestAnimationFrame(() => splash()?.remove());
    })
    .catch((err) => console.error(err));
