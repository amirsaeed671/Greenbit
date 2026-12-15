# Greenbit for Android

The Android app wraps the same React UI with [Capacitor](https://capacitorjs.com), syncs through the same end-to-end encrypted relay, and (once finished) adds home-screen widgets that work without opening the app. It is built for **F-Droid**: no Google Play Services, Firebase or push.

Everything lives in this repo, next to the web app, and builds from the same commit.

## Layout

| Path | What |
|---|---|
| `src/platform/` | Web and Android implementations of relay URL, public origin, notifications, the mirror bridge, back button and deep links. `VITE_TARGET=android` picks `android.ts` (a Vite alias), every other build `web.ts`. |
| `src/platform/mirrorSync.ts` | Keeps the app's IndexedDB and the native mirror in step: full reconcile on start and resume, Dexie hooks push edits (500 ms debounce), `mirrorChanged` pulls widget edits. Newest clock stamp wins, nothing is re-stamped. |
| `core-bundle/` | `core.js`: the app's pure logic (quick add, task completion, filters, habit progress, notes previews, reminders, merge, clock) bundled into one file for the native side's JS engine. |
| `fixtures/sync-vectors/` | Shared test vectors. The web code writes them (`npm run vectors`); the web tests, `core.js` and the Kotlin tests must all agree with them. |
| `android/` | The Capacitor Android project (app id `me.amirali.greenbit`). |
| `android/sync-core/` | The sync protocol in plain Kotlin/JVM: HKDF keys, gzip + AES-256-GCM, the hybrid logical clock, the relay client and the sync loop (step for step `src/sync/engine.ts`). Tested without the Android SDK. |

## Build

Needs Node 22, JDK 17+ and the Android SDK (platform 36).

```bash
npm ci
npm run cap:sync                 # VITE_TARGET=android web build + core.js, copied into android/
cd android && ./gradlew assembleRelease
```

Tests:

```bash
npm test                                   # includes core-bundle and the sync vectors
npm run check:core                         # core.js bundle-safety + vectors up to date
cd android && ./gradlew -p sync-core test  # Kotlin sync core against the same vectors (no Android SDK needed)
```

If you change sync crypto, the clock or merge, regenerate the vectors with `npm run vectors` and the Kotlin-sealed ones with `UPDATE_VECTORS=1 ./gradlew -p sync-core test`, and both suites must still pass.

CI (`.github/workflows/android.yml`) runs the Kotlin tests, fails on any `com.google.android.gms`, `com.google.firebase` or Play Core dependency, runs the release lint checks, and builds an installable debug APK (artifact `greenbit-debug-installable`, signed with the committed testing-only `android/app/debug.keystore` so each build installs over the last). Signed release APKs come only from the Release workflow.

## How the pieces fit

- **Relay:** the WebView's origin is `https://localhost`, so the relay answers CORS preflights for exactly that origin (`server/relay.ts`). The native Kotlin client doesn't need CORS. The relay URL can be changed under Settings → Sync → Advanced; the native side gets it with the seed.
- **Sync links** are always built with `https://greenbit-six.vercel.app`. The app opens them through an App Link (verified by `public/.well-known/assetlinks.json`, which holds the release key's fingerprint; only builds signed with that key, from GitHub or F-Droid, open links directly) or `greenbit://sync#k=…`.
- **Seed handoff:** joining, leaving or renaming the device calls `handOffToNative()` in `src/sync/engine.ts`, which passes the seed, device id, device name and relay URL to the native side (to be stored with an Android Keystore key).
- **Reminders:** on Android the web scheduler is off; the native scheduler (still to be written) sets alarms from the mirror so reminders fire with the app closed.
- **Backups:** Android cloud backup and device transfer are disabled. Data leaves the device only through Greenbit's own encrypted sync or an export you make.

## Status

Done and tested:

- [x] Platform layer (web and Android), configurable relay URL, canonical origin for sync links
- [x] Relay CORS + `OPTIONS`
- [x] `SYNCED` moved to `src/core`; CI check that `core.js` pulls in no DOM, Dexie, React or Capacitor code
- [x] App ↔ mirror reconcile and hooks (`mirrorSync.ts`, tested against an in-memory mirror)
- [x] Reminders and sync handoff go through the platform layer
- [x] `core.js` with task filters (Today, Upcoming, Overdue, Inbox, project, date, Completed in the last 7 days), quick add, completion, habits, most-used amount, notes, reminders, merge and clock
- [x] Sync vectors; web code, `core.js` and Kotlin all pass them, including blobs sealed by Kotlin opened by the web code
- [x] Kotlin sync client: keys, crypto, clock, relay client, sync loop with conflict backoff and forced write after two rejections
- [x] Capacitor project, `minSdk 26`, no Google services plugin, `dependenciesInfo` off, version from `package.json`, deep-link intent filters, camera permission, cloud backup off

Written, compiling and lint-clean, not yet run on a device (this build machine has no KVM for an emulator):

- [x] `GreenbitPlugin` (the bridge `src/platform/android.ts` calls), mirror SQLite store with seq cursor, purge and `<deviceId>-w` stamps
- [x] `CoreEngine`: JavaScriptSandbox where the device supports it. **Change from the plan:** the fallback is an off-screen WebView running the same `core.js`, not QuickJS built from source. It needs no NDK and has no native code to reproduce, and every Android device already has a WebView.
- [x] Keystore seed storage, `SyncWorker` (⟳ expedited, ~10 s after edits, every 30 min on a network, after boot)
- [x] Native reminder scheduler with Complete / Snooze actions. It uses `USE_EXACT_ALARM` (Android 13+) and `SCHEDULE_EXACT_ALARM` (Android 12), and falls back to inexact alarms if those are refused.
- [x] Glance widgets:
  - Tasks: per-widget filter, checkboxes, sections, ⟳ and ＋.
  - Habits: plant, tier progress, streak, quick ＋ with a ✓ tick, and ⋯ to log an amount.
  - Single habit: progress ring, chosen when placed.
  - Notes: pinned first; tap opens the note.
  - Insights: the Insights page in brief for the last 30 days. It shows completion rate with its change against the 30 days before, best streak, tasks done in the last 7 days, a 4-week activity strip, active days and sunlight.
  - Every widget shows "Synced X ago" or "Sync is off".
- [x] Popups (Compose, Material 3, translucent):
  - Quick add, with live parsing and highlighting plus Today / Tomorrow / date / project / priority chips.
  - Task: rename, complete or reopen, reschedule, delete.
  - Widget filter, habit entry, quick note, and choosing a habit.

Still to do:

- [ ] Run on a device or emulator and fix what turns up; instrumented tests for the mirror, plugin and widgets
- [x] App icon and splash in Greenbit colours
- [ ] Export/import through the system file picker and share sheet
- [x] Fastlane metadata and screenshots, fdroiddata recipe (`fdroid/me.amirali.greenbit.yml`), Release workflow
- [x] `assetlinks.json` and `AllowedAPKSigningKeys` set to the release key

## Releasing

Greenbit is published on F-Droid as a **reproducible build**. F-Droid builds the tagged source itself, compares its APK with the one we signed and attached to the GitHub release, and if they match (apart from the signature) ships ours. Users can then update between F-Droid and GitHub builds, and sync links to `greenbit-six.vercel.app` open in the app.

### One-time setup

1. Create the release key on your own computer, and back it up somewhere safe. If it is lost, existing installs can never be updated.

   ```sh
   keytool -genkeypair -v -keystore greenbit-release.jks -alias greenbit \
     -keyalg RSA -keysize 4096 -validity 10000
   ```

2. Add four repository secrets (Settings → Secrets and variables → Actions):

   | Secret | Value |
   | --- | --- |
   | `GREENBIT_KEYSTORE_BASE64` | `base64 -w0 greenbit-release.jks` |
   | `GREENBIT_KEYSTORE_PASSWORD` | keystore password |
   | `GREENBIT_KEY_ALIAS` | `greenbit` |
   | `GREENBIT_KEY_PASSWORD` | key password |

3. Put the certificate's SHA-256 fingerprint (`keytool -list -v -keystore greenbit-release.jks -alias greenbit`, lowercase, no colons) in `AllowedAPKSigningKeys` in `fdroid/me.amirali.greenbit.yml`, and in `public/.well-known/assetlinks.json` (colon-separated, uppercase) for app links.

### Each release

1. Bump `version` and `androidVersionCode` in `package.json` (code = major×10000 + minor×100 + patch), and add `fastlane/metadata/android/en-US/changelogs/<code>.txt`.
2. Commit, then tag and push: `git tag v1.2.3 && git push origin v1.2.3`.
3. The **Release** workflow builds the unsigned APK, signs it with `apksigner` and publishes `greenbit-1.2.3.apk` on a GitHub release.
4. F-Droid's checkupdates bot sees the tag and adds the build to fdroiddata on its own (`AutoUpdateMode: Version`). Nothing else to do.

### First submission to F-Droid

Fork [fdroiddata](https://gitlab.com/fdroid/fdroiddata) on GitLab, copy `fdroid/me.amirali.greenbit.yml` to `metadata/me.amirali.greenbit.yml`, check it with `fdroid lint me.amirali.greenbit` and `fdroid build me.amirali.greenbit` if you have fdroidserver, and open a merge request using the "App inclusion" template.

### Reproducibility

F-Droid only ships our signed APK if its own build of the tag is byte-identical, so the build must not embed timestamps, absolute paths or machine-specific values. The first submission was closed until the app has been maintained for 3 months, so CI no longer checks this on every push. Before resubmitting, restore the "Build again from a clean copy in another directory and compare" step in `android.yml` from git history and make sure it passes.
