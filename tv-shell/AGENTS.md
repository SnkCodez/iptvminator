# IPTVnator for Android TV and Fire TV

The APK runs the Angular PWA from `apps/web` in an Android WebView. Its embedded
Java backend serves the PWA and provider APIs over loopback, so the installed app
runs without a separately hosted backend. The shell adds remote navigation through
`tv.js` and native integration for file selection and external playback. See the
[shell structure](README.md#structure) for the owning directories.

## Run locally in a browser

After installing workspace dependencies, run these commands from the repository root.

```sh
pnpm nx build web --configuration=pwa
WWW="$PWD/dist/apps/web" tv-shell/devserver/run-dev.sh
```

Open <http://127.0.0.1:43330>. The Node reference server serves the built PWA
and starts a synthetic provider. Use the arrow keys and Enter for navigation,
F9 for Back, F10 for Menu, and F8 for Play/Pause.

## Validate changes

- With the dev server running, run `node tv-shell/tests/tv-remote.mjs`,
  `node tv-shell/tests/tv-longlist.mjs`, `node tv-shell/tests/tv-zones.mjs`,
  `node tv-shell/tests/tv-fullscreen.mjs`, `node tv-shell/tests/tv-theme-picker.mjs`,
  `node tv-shell/tests/tv-card-borders.mjs`, `node tv-shell/tests/tv-settings-leave.mjs`,
  `node tv-shell/tests/tv-settings-notice-space.mjs`, `node tv-shell/tests/tv-splash.mjs`,
  `node tv-shell/tests/tv-splash-scene.mjs`, `node tv-shell/tests/tv-splash-stages.mjs`,
  `node tv-shell/tests/tv-splash-signal.mjs`,
  `node tv-shell/tests/tv-start-scene-still.mjs` (the native still against the
  page's scene) and `node tv-shell/tests/tv-channel-card-theme-contrast.mjs`
  (Media3's channel card in every theme, 3:1) for Chromium remote-control,
  start-screen and channel-card coverage.
- Run `node --test tv-shell/tests/*.test.mjs` for reference server and fixture
  checks. Run `./gradlew :backend:check` from `tv-shell/android` for the Java backend.
- For WebView and native bridge changes, follow the [Android emulator checks](README.md#developing-and-testing-on-a-pc).
  For a local APK build, follow the [JDK 17 and Android SDK instructions](README.md#locally-android-studio-or-the-command-line).
