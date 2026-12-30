# Fastlane builds and deployment

[Back to package overview](../README.md). Read when running native build or upload lanes. See [store metadata](./store-metadata.md) for listings and privacy declarations, and [signing](./signing.md) for CI credentials.

## Fastlane

This project uses [Fastlane](https://fastlane.tools/) for automated builds and deployments.

### Setup

```bash
# Install Ruby dependencies for Android
cd packages/mobile/android
bundle install

# Install Ruby dependencies for iOS
cd packages/mobile/ios/App
bundle install
```

### Available Lanes

#### Android (`packages/mobile/android`)

Google Play app-content declarations are managed separately from listing and
binary uploads. See the [Android disclosure guide](../android/fastlane/play-disclosures.md)
for the Data safety CSV lane, the 1.13.0 audit, submission status, and deletion
requirements.

| Lane                    | Description                                    |
| ----------------------- | ---------------------------------------------- |
| `build_debug`           | Build debug APK                                |
| `build_release`         | Build release APK (signed)                     |
| `build_aab`             | Build release AAB for Play Store               |
| `deploy_internal`       | Upload to Play Store internal track            |
| `deploy_beta`           | Upload to Play Store beta track                |
| `deploy_production`     | Upload to Play Store production                |
| `promote_to_production` | Release the beta build to all production users |

`promote_to_production` releases the beta binary unchanged. Beta builds from CI
show test ads, so [build for production](./monetization.md) instead when the
release needs live ads.

```bash
cd packages/mobile/android
bundle exec fastlane build_debug
bundle exec fastlane build_release
```

Dry-run the Android Ruby pipeline without building or uploading:

```bash
cd packages/mobile
vp run ruby:check:android
```

#### iOS (`packages/mobile/ios/App`)

For product page header and search artwork automation, read the
[creative asset guide](./app-store-creative-assets.md). The
[checked-in manifest](../ios/App/fastlane/creative_assets/manifest.json) selects
the English and Spanish header videos and search images. The
`deploy_appstore_full` lane stages them before the build and attaches them
after metadata upload and before version review. Merging
their files does not upload or publish anything. Editable source and regeneration commands
are documented in the [creative generation guide](../../screenshots/docs/creative-assets.md).

**Build Lanes:**

| Lane            | Description                       |
| --------------- | --------------------------------- |
| `build_debug`   | Build debug app for simulator     |
| `build_release` | Build release IPA for App Store   |
| `build_adhoc`   | Build ad-hoc IPA for distribution |

**Deployment Lanes:**

| Lane                     | Description                                      |
| ------------------------ | ------------------------------------------------ |
| `deploy_testflight`      | Build and upload to TestFlight                   |
| `deploy_testflight_full` | Build, upload to TestFlight, and update metadata |
| `deploy_appstore`        | Build and upload to App Store (binary only)      |
| `deploy_appstore_full`   | Build and upload with metadata (full deployment) |
| `submit_review`          | Submit existing build for App Store review       |

**Metadata Lanes:**

| Lane                              | Description                                                                   |
| --------------------------------- | ----------------------------------------------------------------------------- |
| `upload_metadata_and_screenshots` | Upload metadata and screenshots (no build)                                    |
| `upload_metadata`                 | Upload metadata only (no build)                                               |
| `upload_screenshots`              | Upload screenshots only                                                       |
| `stage_creative_assets`           | Upload selected header/search images or videos without attaching them         |
| `upload_creative_assets`          | Upload selected header/search images or videos and attach them to the release |

Screenshot synchronization polls Apple every 30 seconds. After five minutes of
processing, incomplete screenshots enter Fastlane's delete-and-reupload retry
path; completed screenshots are preserved. The entire synchronization has a
15-minute limit, so persistent Apple processing failures still stop deployment
before review submission. Timeout logs identify the affected screenshot IDs,
filenames, and states.

`deploy_appstore_full` uploads the selected creatives before building, so Apple
processes them during the build. App Store deployments wait up to ten minutes
for the uploaded version/build pair and explicitly attach it to that exact iOS
version before placing creatives. `deploy_appstore_full` then waits up to 20
minutes for the creatives to finish processing, attaches them, and submits the version
for review by default. `submit_for_review:false` still attaches the build and
creatives. `deploy_appstore` attaches only the build.

App Store Connect keeps one editable iOS version, and Fastlane treats a version
that is waiting for review as editable. Before changing App Store metadata,
`deploy_appstore_full` and `submit_review` cancel any in-progress review
submission, including one already in review, and wait up to ten minutes for the
cancellation. The new release then reuses that version. Logs name the cancelled
version and submission. `submit_review` uploads no metadata, so it replaces
only a review of the same version; for an older version in review it stops
before cancelling and points to `deploy_appstore_full`. `deploy_appstore` and
`deploy_appstore_full submit_for_review:false` do not submit a replacement, so
they stop before changing a version in review. Every lane waits for a
cancellation already in progress before continuing.

If a release stops after the binary upload, recover without rebuilding or
uploading the IPA again:

```bash
bundle exec fastlane submit_review app_version:1.13.6 build_number:10130600 automatic_release:true
```

Use the version and build number from the failed release. This lane waits for
that build, attaches it, reuses/uploads and places the selected creatives, then
submits the version. Omitting the pair defaults to the local native project's
version and build number; `build_number:latest` also uses the local build number.

The creative asset lane defaults to the native project's version. Use
`upload_creative_assets app_version:1.14.0 preflight:true` to validate the selected
file checksums and inspect Apple's current specifications, target localizations,
and placement groups without uploading or changing placements. Normal release
uploads reuse matching assets and placements. They replace only the selected
locale/type/group slots after all selected assets finish processing. Other
artwork is preserved. The selected creatives are reviewed and released with the
app version.

Video readiness checks both the asset status and Apple's nested
`previewFrameImage.state.state`. Poster processing errors stop placement and
review; logs and the creative asset report include the poster state and errors.

**Utility Lanes:**

| Lane              | Description                            |
| ----------------- | -------------------------------------- |
| `bump_version`    | Increment version (patch/minor/major)  |
| `set_version`     | Set specific version number            |
| `current_version` | Print current version and build number |

```bash
cd packages/mobile/ios/App

# Build
bundle exec fastlane build_debug
bundle exec fastlane build_release

# Deploy to TestFlight
bundle exec fastlane deploy_testflight

# Full App Store deployment with metadata and submission for review
bundle exec fastlane deploy_appstore_full

# Upload without submitting for review
bundle exec fastlane deploy_appstore_full submit_for_review:false

# Auto-release after approval
bundle exec fastlane deploy_appstore_full automatic_release:true

# Update metadata only (no new build)
bundle exec fastlane upload_metadata

# Update metadata and screenshots (no new build). Prepare the complete screenshot
# set first (see store-metadata.md): any missing locally are removed from the listing.
bundle exec fastlane upload_metadata_and_screenshots
```

Dry-run the iOS Ruby pipeline without signing, building, or uploading:

```bash
cd packages/mobile
vp run ruby:check:ios
```

### Environment Variables

#### Android

| Variable                    | Description                              |
| --------------------------- | ---------------------------------------- |
| `ANDROID_KEYSTORE_FILE`     | Path to the release keystore file        |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore password                        |
| `ANDROID_KEY_ALIAS`         | Key alias in the keystore                |
| `ANDROID_KEY_PASSWORD`      | Key password                             |
| `GOOGLE_PLAY_JSON_KEY_FILE` | Path to Google Play service account JSON |

#### iOS

| Variable                                | Description                                    |
| --------------------------------------- | ---------------------------------------------- |
| `IOS_DISTRIBUTION_CERTIFICATE_BASE64`   | Base64-encoded distribution certificate (.p12) |
| `IOS_DISTRIBUTION_CERTIFICATE_PASSWORD` | Password for the .p12 certificate              |
| `IOS_PROVISIONING_PROFILE_BASE64`       | Optional base64-encoded provisioning profile   |
| `IOS_REFRESH_PROVISIONING_PROFILE`      | Set to `true` to refresh the App Store profile |
| `APP_STORE_CONNECT_API_KEY_ID`          | App Store Connect API Key ID                   |
| `APP_STORE_CONNECT_API_ISSUER_ID`       | App Store Connect API Issuer ID                |
| `APP_STORE_CONNECT_API_KEY_CONTENT`     | Base64-encoded App Store Connect API Key (.p8) |
