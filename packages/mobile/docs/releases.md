# Mobile releases and CI

[Back to package overview](../README.md). Read when validating native changes or publishing builds. Configure [signing and CI secrets](./signing.md) before release workflows.

## GitHub Actions

The `CI` workflow includes a `Check Android` job that performs an Android
Capacitor sync check, then runs Gradle lint, unit tests, debug APK assembly, and
release AAB bundling without Play Store or release signing credentials. Use
this as the required dry-run for Gradle, Android Gradle Plugin, SDK, or native
Android project changes.

On branch pushes, [Mobile Changes](../../../tools/ci/mobile-changes.mts)
checks the full diff from the default branch's merge base, including earlier
pushes and cumulative queue candidates. Default-branch pushes use the delivered
commit range. CI runs all checks weekly and whenever the diff is uncertain.

Ordinary PWA, UI and translation edits skip native jobs. Changes to the native
projects, plugins, build inputs or Ruby pipelines select the affected checks.
`Mobile Sync (android)` verifies the result of `Check Android` when it runs and
performs its own sync for sync-only changes. On pushes, the workspace build excludes
the mobile wrapper so it doesn't run Capacitor a second time. The weekly run
uses the full root build to exercise the production wrapper task and the
default platform selection in `sync.sh`.

A `workflow_dispatch` workflow is available for building mobile apps in CI. Navigate to **Actions > Mobile Build** in GitHub and select:

- **Platform**: `android`, `ios`, or `both`
- **Build type**: `debug` or `release`
- **Android artifact**: `apk` or `aab` (for release builds)
- **iOS export method**: `app-store` or `ad-hoc` (for release builds)

Add the `android:internal-testing` label to a non-fork pull request to build
signed Android APK and AAB artifacts from the PR head, upload the AAB to the
Google Play internal testing track, and comment on the PR with links to both
artifacts. The workflow computes a temporary Android `versionCode` from the
highest version code already present in Play Store tracks and fails before it
reaches the next release version-code range, so PR uploads do not silently block
the next production patch release. After a successful internal release and PR
comment, the workflow removes the label.

Add the `ios:testflight` label to a non-fork pull request to build a signed iOS
release from the PR head and upload it to TestFlight. The workflow computes a
temporary iOS version/build pair from the next patch TestFlight train, then
fails before it reaches the following patch's build-number range. This avoids
uploading to a released App Store train that App Store Connect has already
closed for new pre-release builds. After a successful TestFlight upload, the
workflow comments on the PR with the TestFlight version/build details and
removes the label.

Published, non-prerelease GitHub releases tagged as `@trizum/mobile@*` also
trigger the shared release workflow. That path reuses the mobile build and
store deployment workflows to upload the [reviewed screenshots](../../screenshots/README.md#prepare-a-release), publish Android to the
Play Store production track with `release_status` `completed`, submit iOS to
App Store review and release automatically after approval, and
attach the signed Android APK and AAB to the GitHub release.

For a [selective release](../../../docs/selective-releases.md), the PWA and
mobile versions move together. Store uploads from a release tag verify the
mobile manifest and reject pending changesets that would bump mobile. Manual
store uploads still require an empty changeset queue.

The iOS release workflow uses `submit_for_review: true` and
`automatic_release: true`. Repository metadata, including release and review
notes, overwrites the corresponding App Store Connect fields.
