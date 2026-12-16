# AGENTS.md

Guidance for AI coding agents (and humans) working in this repository.

Greenbit is a local-first, offline-ready productivity PWA: Todoist-style **tasks**, Markdown **notes**, and **habits** that grow like plants. Data lives in the browser's IndexedDB; optional sync is end-to-end encrypted through a zero-knowledge relay. There are no accounts. It ships as a web app (Vercel) and an Android app (Capacitor, published on F-Droid). License: AGPL-3.0-only.

## Commands

npm with `package-lock.json` (CI uses `npm ci`). Node 20+ for the web app; Node 22 for Android builds (Capacitor 8 CLI).

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite dev server on http://localhost:5173 |
| `npm run build` | `validate:quotes` → `tsc -b` → `vite build` into `dist/` |
| `npm test` | Vitest, run once (jsdom, `fake-indexeddb`) |
| `npm run typecheck` | `tsc -b` (strict; there is **no** ESLint or Prettier, so this is the only static check) |
| `npm run check:core` | Builds `core.js` in memory to check it's bundle-safe, and checks that the sync vectors are fresh |
| `npm run build:core` | Writes `android/app/src/main/assets/core.js` |
| `npm run vectors` | Regenerates `fixtures/sync-vectors/` |
| `npm run build:android` | Web build with `VITE_TARGET=android` (Android platform layer, no service worker) |
| `npm run cap:sync` | `build:android` + `build:core` + `cap sync android` |
| `npx vitest run <path>` / `-t "<name>"` | Run one file or folder, or filter tests by name |
| `cd android && ./gradlew -p sync-core test` | Kotlin sync tests (`UPDATE_VECTORS=1` regenerates `kotlin-sealed.json`) |

**Before you call work done**, run what CI runs: `npm run typecheck && npm run check:core && npm test`.

## Layout

```
src/core/        Pure domain logic (types, dates, hlc, streaks, plant, xp, tasks, quickadd, reminders, ...). No React/Dexie/DOM.
src/db/          Dexie schema (db.ts), repositories (repo.ts, taskRepo.ts, noteRepo.ts), live-query hooks (hooks.ts)
src/sync/        E2E sync: crypto.ts (WebCrypto), merge.ts (LWW by HLC), engine.ts (relay client), qrScan.ts
src/platform/    Platform interface (types.ts) + web.ts / android.ts, chosen at build time
src/reminders/   In-page reminder scheduler (web only)
src/store/ui.ts  Zustand, UI state only (data comes from Dexie live queries)
src/pages/, src/components/   React UI; routes in src/App.tsx (react-router 6, lazy pages)
src/components/ui/            Popover, Select, TimeInput, MonthCalendar: the app's own pickers and menus
src/styles/global.css         The only stylesheet: plain CSS, tokens as CSS custom properties on :root (+ dark mode)
src/data/        Static data: plants, colors, quotes.json (validated by `validate:quotes`)
server/, api/sync.ts          Sync relay (pure handler; Supabase Postgres store, else Vercel Blob; Vercel Function)
supabase/migrations/          The relay's table (relay_chains)
core-bundle/     esbuild bundle of src/core → core.js, run inside Android in an embedded JS engine
android/         Capacitor app (Kotlin, Compose, Glance widgets); android/sync-core = Kotlin port of the sync engine
fixtures/sync-vectors/        Cross-implementation test vectors (web, core.js, Kotlin)
fdroid/, fastlane/            F-Droid recipe and store metadata
docs/            android.md (current); PLAN.md (the original habit-only plan, partly outdated)
```

## Core rules

### Data and logic
- **Never store derived values.** Only habits, entries, tasks, notes and the like are stored. Streaks, ticks, XP, levels, plant stages, badges and colours are computed at read time (`src/core/{status,history,streaks,plant,xp,badges,analytics}.ts`). Editing an entry or a threshold must re-derive everything.
- **`src/core` stays pure.** It must not import React, Dexie, Zustand, Capacitor, TipTap, `@vercel/*`, `src/{db,pages,components,store,platform,reminders}` or `src/sync/{engine,crypto,qrScan}`, and must not touch DOM globals (`window`, `document`, `navigator`, `localStorage`, `indexedDB`). `core-bundle/build.mjs` enforces this. Core functions don't read the clock or time zone: callers pass `today`, `nowTime` and `nowIso`.
- **Dates are local `YYYY-MM-DD` strings, never UTC.** Use `src/core/dates.ts` (`toDateStr`, `parseDate` pins to noon, `todayStr`). `dueTime` is `HH:mm`; reminders are local `YYYY-MM-DDTHH:mm`; `updatedAt` and `deletedAt` are ISO timestamps.
- **Always write through the repo** (`src/db/repo.ts`: `save`, `patch`, `remove`, `updateSettings`). It stamps `hlc` and `updatedAt` and wraps the write in `trackWrite`. Never call Dexie `put` directly. IDs come from `uid()`.
- **Deletes are soft** (a `deletedAt` tombstone, purged after 60 days). Reads must filter tombstones (`useTable` in `src/db/hooks.ts` does this).
- **Schema changes** go in a new `this.version(n)` in `src/db/db.ts`. Never edit an old version.
- **Adding a synced table** means updating `SYNCED` in `src/core/synced.ts`, the Dexie version, the `core-bundle/index.ts` types, and the sync vectors.
- The `local` table is device-only: device id, clock, cursors, fired reminders. It is never synced or exported.

### Sync wire format (frozen)
- The format is fixed. That covers HKDF-SHA256 (salt `greenbit-sync-v1`, infos `relay-key` / `encryption-key` / `fingerprint`), JSON → gzip → AES-256-GCM, `base64url(iv‖ct)`, `SyncState` `{v:1,…}`, the HLC string `<ms b36>:<counter b36>:<deviceId>`, and the relay path `greenbit-sync/v1/<sha256(relayKey)>.json`.
- Any change to crypto, the clock or merge must be mirrored in Kotlin (`android/sync-core`: `Crypto.kt`, `Hlc.kt`, `SyncClient.kt`). After such a change, regenerate the vectors (`npm run vectors`, then `UPDATE_VECTORS=1 ./gradlew -p sync-core test`), and make sure the web, `core.js` and Kotlin suites all pass.
- The relay stays zero-knowledge. Never log or store the seed or the relayKey. Writes are conditional on the ETag (`ifMatch`); only "Repair" uses `force`. Records where the remote copy wins are stored as-is and never re-stamped.
- Relay CORS allows only `https://localhost` (the Capacitor WebView). A new client origin, such as an extension or a desktop shell, needs a deliberate CORS change in `server/relay.ts`.

### Platforms
- `src/platform/index.ts` re-exports `@platform-impl`. `vite.config.ts` aliases it to `android.ts` when `VITE_TARGET=android`, and to `web.ts` otherwise; `tsconfig.json` paths point at `web.ts`.
- `Platform` (`src/platform/types.ts`) is `{ native, relayUrl(), publicOrigin(), mirror, notifications, init(navigate) }`.
- Today `native: true` means "Android". It turns off the JS reminder scheduler (`src/main.tsx`). A new target should add a real capability flag rather than overload `native`.
- The PWA service worker (vite-plugin-pwa + `public/sw-reminders.js`) is web-only and is disabled for the Android build.
- `capacitor.config.ts`: the `appId` (`me.amirali.greenbit`), `hostname: localhost` and `androidScheme: https` must not change. Changing them would break IndexedDB origin continuity and relay CORS.

### Android and releases
- No Google Play Services, Firebase or Play libraries; CI fails the build if they appear.
- Keep the release build **reproducible** (F-Droid will verify it when the app is resubmitted): don't add timestamps, absolute paths or machine-specific values to anything built. CI no longer checks this on every push; restore the double-build check in `android.yml` (see git history) before resubmitting.
- The version comes from `package.json` (`version` and `androidVersionCode` = major·10000 + minor·100 + patch).
- To release: bump both versions, add `fastlane/metadata/android/en-US/changelogs/<code>.txt`, then tag `vX.Y.Z`. The Release workflow signs and publishes the APK, and F-Droid picks up the tag.
- Never commit keystores. The release cert fingerprint lives in `fdroid/me.amirali.greenbit.yml` and `public/.well-known/assetlinks.json`.

### UI
- Forms use the pickers in `src/components/ui` (Popover, Select, TimeInput, MonthCalendar) and `SchedulePicker`, not native `<select>` or date/time inputs, so they look the same on every device. Popovers dock to the bottom of the screen below 640px.

### Product tone
- The tone is gentle: nothing is ever "killed" or punished for a missed period. An open, unmet period is `pending`, not a miss, and wilting is visual only.
- Every quote needs a named primary source (`npm run validate:quotes`).

## Tests
- Vitest with globals and jsdom. Setup is in `src/test/setup.ts` (jest-dom, `fake-indexeddb/auto`, `matchMedia` polyfill).
- Tests live next to the code as `*.test.ts(x)`. New logic in `src/core` must have tests.

## Conventions
- Commit subjects are short, sentence-case and imperative, with no trailing period and no Conventional-Commit prefix. Examples: "Fix the Release signer check; allow re-running a release". An optional scope prefix is fine, such as "Android: …" or "CI: …".
- Commits are authored by the repository owner's git identity. Don't add AI co-author or "generated with" trailers.
- History is linear (no merge commits). Ship tests in the same commit as the feature.

## CI (`.github/workflows`)
- `test.yml`: Node 20 and 22, running typecheck, `check:core` and `npm test`.
- `android.yml`: the Kotlin `sync-core` tests; `cap:sync`; a check for banned dependencies; release lint; a debug APK.
- `release.yml`: runs on `v*` tags. It checks the version, signs the APK, verifies the signer against the F-Droid recipe, and creates a GitHub release.
