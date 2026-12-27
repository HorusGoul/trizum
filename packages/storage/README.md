# @trizum/storage

Use [the PWA storage module](../pwa/src/lib/storage.ts) for client state.
[Bootstrap](../pwa/src/bootstrap.tsx) opens storage before authentication or
either Automerge repository starts. The module exposes synchronous
`preferences.getItem`, `setItem` and `removeItem` and an Automerge adapter at
`appStorage.documents`. Await `appStorage.flushPreferences()` to confirm that
pending native writes have completed.

## Backends and migration

- Browsers and older Capacitor shells use localStorage and the existing
  `trizum` IndexedDB database. The web worker opens its own connection.
- With the native plugin installed, the main thread and worker share one
  adapter. Rust stores binary values in SQLite. The main thread handles
  Capacitor calls on behalf of the worker.
- During rollout, writes and removals commit to IndexedDB first. Automerge
  can delete old chunks only after the new snapshot is durable there. Reads
  normally use SQLite. A failed read retries against IndexedDB. If a SQLite
  write fails, the adapter reports the error and uses IndexedDB for the rest
  of that session. An IndexedDB write failure rejects the operation, including
  an abort after the request succeeds. The stores have no shared transaction.
- Before either repository opens, [reconciliation](./src/migration.ts) compares
  keys, imports missing snapshots, incremental chunks and mutable records in
  batches of up to 16 records and 4 MiB of encoded keys and values, then prunes
  obsolete chunks. A larger record crosses the bridge on its own. This
  includes offline edits and deletes from an older app. A string key outside Automerge's array key range marks a
  paired IndexedDB database. When the WebView database is gone, startup copies
  missing records back from SQLite before writing that marker. If reconciliation
  fails, startup stops and can retry safely.
- Until cutover, native clients should read documents through Rust and route
  mutations through the shared adapter. Direct SQLite edits bypass rollback
  replication and can be overwritten at the next launch.
- Add a non-secret preference name to `sharedKeys` to migrate it. The app
  declares `partyListId` in `documentIdKeys` so SQLite only selects a list
  after its first snapshot is durable. A restored WebView repopulates an
  empty native database even when it still has mirror markers. Other
  settings stay in localStorage. Each shared key records the last mirrored
  value and any pending write so startup
  can detect older app changes, including removals. External changes take
  effect at the next launch.

## Native clients

The [Rust crate](./rust/src/lib.rs) exposes `Store::open` on native platforms.
[Swift](../mobile/ios/App/App/TrizumStore.swift) and
[Java](../mobile/android/app/src/main/java/app/trizum/capacitor/TrizumStore.java)
locate the database and call the Rust C or JNI entry point without requiring
a running WebView. Android stores `trizum.sqlite` in the app's no-backup directory.
iOS stores it in the app's private Application Support directory.

Each key segment uses JavaScript `encodeURIComponent` escaping and ends in
`/`. The `preferences/partyListId/` value is UTF-8. A prefix read of
`documents/<documentId>/` returns the Automerge chunks for that document.
The [bridge](./src/native.ts) uses base64 for binary transport. Native Rust
callers can work directly with the bytes. A prefix delete of `documents/`
preserves preferences and migration metadata.

A widget can read the last saved list and document chunks directly from
SQLite without calling `readSession()` or starting the WebView. Local data
remains usable when credentials are unavailable. Only request the bearer
token for an authenticated network operation. It grants the full session.

On iOS, the session uses the app's default Keychain access group. The item is
available after the first unlock and stays on that device. Android uses a
Keystore-backed AES-GCM key and verifies the committed bytes after a write.
A missing key or invalid authentication tag means the session is gone.
During upgrade, the app removes the WebView
token after the protected write succeeds. An interrupted token change clears
the session on restart. Repeated headers for an already saved token are ignored.
The token is never mirrored back to localStorage or
SQLite, so an older build may require signing in again. On re-upgrade,
a token written by that build takes precedence. Removal of a previously
remembered account signals sign-out. If protected session access fails,
the app keeps the last remembered display identity offline and retries at
the next launch. Explicit sign-out and a confirmed missing token still clear
that identity.

For a Rust WebAssembly client, pass the result of `await openStorage(...)`
into a wasm-bindgen function accepting [`WebStore`](./rust/src/web.rs).
Its `documents()` and `preferences()` methods call the same browser backends.
The web PWA itself needs no extra Wasm module.

## Building and testing

Install stable Rust through rustup. Xcode and Gradle run the build scripts.
Install the targets for the platforms you build.

```sh
# iOS on macOS
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios

# Android on Linux or macOS with NDK 28.2.13676358 or ANDROID_NDK_HOME set
rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
```

From this package directory, run the browser tests, the Automerge round trip
against the host Rust library, and the crate checks with these commands.

```sh
vp run test
vp run test:native
cd rust
cargo test --locked
rustup target add wasm32-unknown-unknown
cargo check --locked --target wasm32-unknown-unknown
```

For device verification, upgrade an existing signed-in installation offline,
open a saved party, make an edit and relaunch. Check that the native client can
read the same list ID and session. Sign out and confirm the session is absent
after relaunch. Then install an older build with the same app data, edit
offline, switch accounts and upgrade again. Verify both the edit and the
active list before reconnecting. Repeat with a fresh install.
