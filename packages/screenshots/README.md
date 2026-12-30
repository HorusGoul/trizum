# trizum screenshots

## Prepare a release

Fastlane reads the reviewed English (USD) and Spanish (EUR) screenshots directly
from the [iOS screenshots](../mobile/ios/App/fastlane/screenshots/) and
[Android metadata](../mobile/android/fastlane/metadata/android/) directories.
Releases never run the capture tools.

To refresh the winter campaign after a UI change, run these from the repo root
after `vp install`. The first command installs Chromium on a new machine.

```sh
vp run --filter @trizum/screenshots setup
vp run --filter @trizum/screenshots winter
vp run --filter @trizum/screenshots preview
```

On a fresh runner without a local Portless proxy, use an unprivileged HTTP
port and a private state directory for the capture step. The manual workflow
uses the same settings.

```sh
PORTLESS_HTTPS=0 PORTLESS_PORT=1355 PORTLESS_STATE_DIR="$(mktemp -d)" \
  vp run --filter @trizum/screenshots winter
```

The [capture journey](../pwa/e2e/store/winter.capture.ts) builds the local PWA,
seeds three groups and saves stable screenshots of six screens in each
language. [The layout](./src/winter/layout.ts) adds the headlines, characters
and winter scenes. [The renderer](./src/winter/render.ts) exports 48 screenshots
and two Play feature graphics. Use `winter:compose` to rerender from cached
captures after changing just the artwork. Both commands replace the ignored
working exports. Check the nine contact sheets under `packages/screenshots/previews/`
for clipping, cropping and screen order.

The manual [Preview store artwork](../../.github/workflows/screenshots.yml)
workflow runs the same steps on a chosen branch and saves the exports and
contact sheets as artifacts. Neither route changes the checked-in selections.

After approving a complete set, run both commands from the repo root. They
replace the tracked screenshot sets for all supported locales and the Play
feature graphics. Review the Git diff before committing.

```sh
vp run --filter @trizum/screenshots organize:fastlane --platform ios --output ../mobile/ios/App/fastlane/screenshots
vp run --filter @trizum/screenshots organize:fastlane --platform android --output ../mobile/android/fastlane/metadata/android
```

Edit [listing text](../mobile/docs/store-metadata.md) separately. The App Store
[header and search artwork](./docs/creative-assets.md) use their own manifest.
The [English](./campaign/en/videos/) and [Spanish](./campaign/es/videos/) video
masters include the portrait previews, landscape Play video and its poster.
These require separate editing and manual submission.

## Draft capture tools

- [`vite.config.ts`](./vite.config.ts) and [`package.json`](./package.json)
  are the source of truth for package tasks and scripts.
- [`src/creative-assets`](./src/creative-assets/) contains the editable header animation,
  search concepts, previews, and release selection tools. Read the
  [creative asset guide](./docs/creative-assets.md) to regenerate or update them.
- [`src/main.ts`](./src/main.ts) captures deterministic app states across
  locales and device profiles.
- [`src/store-design.ts`](./src/store-design.ts) defines the draft order, copy, colors and composition.
- [`src/generate-previews.ts`](./src/generate-previews.ts) produces reviewable
  contact sheets showing the final store order.
- [`src/feature-graphic.ts`](./src/feature-graphic.ts) generates localized
  Google Play feature graphics from the same deterministic captures.
- [`src/organize-for-fastlane.ts`](./src/organize-for-fastlane.ts) reshapes the
  generated assets for App Store and Play Store upload flows.

## Package Notes

- Upload-ready screenshots are written under
  `screenshots/<locale>/<device>/`; uncomposed captures are temporary files in
  `.captures/`.
- Google Play feature graphics are written under
  `feature-graphics/<locale>/featureGraphic.png` at 1024×500 pixels.
- Git ignores working exports, raw captures and contact sheets. The reviewed
  campaign files remain in version control.
- The screenshot workflow uploads screenshots and feature graphics in its main
  artifact and uploads contact sheets separately as the `<artifact>-previews`
  job artifact.
- The package targets English and Spanish across Google Play phone and tablet
  sizes, the current App Store 6.9-inch iPhone size, and the required 13-inch
  iPad size.

## Capture and composition

Read [the capture guide](./docs/capture.md) when changing scene order, visual
composition, deterministic state, or filtering development captures.

## Validation

Run the package tasks and scripts defined in [`vite.config.ts`](./vite.config.ts)
and [`package.json`](./package.json):

- `vp run check`
- `vp run setup` on first use to install Playwright browser dependencies with
  the smaller Chromium headless shell
- `vp run start` to capture a new draft
- `vp run compose` to reapply the store design to existing `.captures/` without
  opening the app again; this also regenerates feature graphics
- `vp run feature-graphic` to regenerate only the feature graphics from existing
  Android captures
- `vp run preview` to generate App Store and Google Play contact sheets after a
  full capture; this includes phone and tablet sheets for every locale and
  labels the shared Google Play tablet artwork used for both 7-inch and 10-inch
  slots
- `vp run organize:fastlane --platform <ios|android> --output <path>` to prepare
  store-upload assets; Android output includes the localized feature graphic
