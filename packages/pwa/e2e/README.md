# PWA E2E Harness

This directory holds Playwright browser journeys for the PWA. Use the package
[README](../README.md) first, then use this document for deterministic browser
setup and reusable journey state.

## Canonical Sources

- [`harness/trizum.fixture.ts`](./harness/trizum.fixture.ts) is the shared
  journey fixture for offline boot, seeded state, and browser isolation.
- [`harness/scenarios.ts`](./harness/scenarios.ts) is the source of truth for
  deterministic seeded parties used across journeys.
- [The browser harness API](../src/lib/testing/browserHarnessApi.ts) defines the
  hook signatures shared by the application and browser tests.
- [`harness.spec.ts`](./harness.spec.ts) demonstrates the supported fresh,
  persisted, join, and imbalanced harness states.

## State Strategy

- Start new browser journeys from [`harness/trizum.fixture.ts`](./harness/trizum.fixture.ts)
  instead of importing `@playwright/test` directly.
- The fixture always boots the app with `__internal_offline_only=true` and
  blocks service workers and Sentry network requests. Each Playwright test gets
  a fresh browser context, so local storage, IndexedDB, and party-list state do
  not leak across runs.
- Seed state directly only when it is a precondition, not the behavior being
  tested. Use seeded setup for existing party docs, last-opened party behavior,
  and imbalanced balances.
- Prefer completing membership selection through the real `/join` and `/who`
  UI, even after seeding the underlying party doc. Reserve direct `partyList`
  writes for user-local settings such as `openLastPartyOnLaunch` when that
  setting is the only missing precondition.
- Drive the UI when the journey itself owns the state transition. Party
  creation, invite-code entry, and identity selection should stay visible in
  the test when that flow is the point of the journey.
- Join-flow fixtures should not wait on live sync. Seed the party document
  locally, then drive the `/join` and `/party/$partyId/who` UI on top of that
  local copy.

`harness.setPartyBoost(...)` seeds a server-observed boost snapshot directly in
Automerge for shared-state UI tests. Playwright's local build enables
`VITE_E2E_HARNESS=true` to include this fixture module; normal builds omit it and
expose no boost setter. When using `PLAYWRIGHT_BASE_URL`, serve an E2E build for
these fixture-based tests. Importing an expense file does not copy boosts.

## Helper Boundaries

- Fixture methods own browser boot, seeded Automerge docs, and direct
  `partyList` state writes.
- [`harness.joinSeededParty(...)`](./harness/trizum.fixture.ts) is the default
  shortcut for "already joined party" setup because it seeds the party doc
  directly and then completes membership selection through the real join UI.
- Page objects should stay focused on visible interaction and assertions.
- Locate elements by role, label, text, or a `data-testid` / `data-*` attribute,
  never by a styling class, and do not assert decorative CSS (colours, borders,
  radii, shadows). A restyle must not break a journey; the visual parity suite
  owns the look. The `trizum-e2e/no-class-selectors` and
  `trizum-e2e/no-decorative-css-assertions` lint rules in
  [`tools/oxlint/e2e`](../../../tools/oxlint/e2e) enforce this. When a CSS value is
  the behaviour under test, disable the rule on that line with a reason.
- Avoid hiding a journey's core user actions inside the fixture. If a step is
  what the ticket is validating, keep that interaction in the spec or page
  object even when seeded helpers are available.
- When a journey only needs "an already joined party", prefer
  `harness.joinSeededParty(...)` over recreating the join flow in every test.

## Active screens and navigation

Use [the active screen helpers](./harness/activeScreen.ts) in page objects and
journeys. A retained route can have the same title or controls as the top route.
`activeScreen(page)` follows the current route and excludes parked and inert
screens. A modal may leave no interactive screen. Use `activeDialog(page, name)`,
`activeMenu(page)` or `activeOverlay(page, role, name)` for a sheet, popover or
calculator. They find sibling portal layers and body portals. Use `activeToast`
for notifications in the app shell.

For controls with a known destination, use `clickAndWaitForNavigation(control,
expectedPath, options)` in the page object. It clicks the locator and waits for
the URL, router snapshot and rendered layer to agree. Supply a destination
heading or ready locator for data loaded after navigation. For Back or a gesture,
use `waitForNavigationComplete` with the destination expected by the journey.
`expectSaveAndNavigationComplete` can observe a toast
before waiting for the destination. Check persistence by reopening the document
without forcing storage to flush. See [the regression journeys](./active-screen.spec.ts).
Use `waitForAppWorkerReady` before balance calculations. The E2E build exposes
the stack and worker diagnostics. The reference side of visual comparisons also
accepts older builds with only worker diagnostics.

The `trizum-e2e/screen-readiness` rule rejects direct selector actions like
`page.click(selector)`, generic page selectors, unnamed page headings and
fixed waits. Shared page objects and harness helpers must also scope
`getBy…` and `locator` calls through the active-screen helpers. Keep any
exception local with a reason, such as a Playwright `has` filter evaluated
relative to an already scoped card.

## Validation

CI runs the full Chromium and WebKit suite across six weighted shards, with
up to two workers per shard and at most one running WebKit. To reproduce a
shard from the workspace root, replace `1` with the shard number in this command.

```sh
CI=true PWTEST_SHARD_WEIGHTS=75:121:42:25:51:72 vp run --filter @trizum/pwa test:e2e --shard=1/6
```

Each CI shard uploads a blob report, including retry traces and failure
screenshots. CI merges them into the `playwright-report` artifact on successful
and failed runs. Reports are retained for seven days. The required `E2E` check
verifies that every selected shard passed and all six reports are present.

The GitHub Actions summary shows Playwright wall time per shard (excluding
installation and build), the spread between shards, and retries. The ten
slowest tests include time spent on all attempts. Compare both the slowest
shard and retry counts when tuning workers or shard weights. The weights count
consecutive tests, so rebalance them after adding or removing many tests.

`pwa-offline.spec.ts` explicitly allows real service workers in Chromium to
verify activation, cached offline reload, and deep navigation with a synthetic
party. Other journeys keep service workers blocked for independent contexts.

- `vp run --filter @trizum/pwa test:e2e:install` installs the local browser set.
- `vp run --filter @trizum/pwa test:e2e:install:ci` provisions a bare Linux host
  with system dependencies, WebKit, and the smaller Chromium headless shell.
  CI uses the preinstalled container browsers instead.
- `vp run --filter @trizum/pwa test:e2e e2e/harness.spec.ts`
- `vp run --filter @trizum/pwa test:e2e e2e/smoke.spec.ts`

### CI build/setup path

The [app selector](../../../tools/ci/app-selection.mts) runs the full suite
for app changes, individual specs, shared inputs and uncertain diffs. The
required `E2E` check accepts an intentional skip only if the selector succeeded
and the image, shard and report jobs all skipped. Otherwise it requires all
three stages to succeed.

Each shard runs in the version-pinned official Playwright Noble container on
an `ubuntu-24.04` host. The image includes browsers and their system dependencies,
so shards do not run apt or download browsers. The setup-vp action installs
the repository's Node version, root tools, and the workspace dependencies of
the PWA and `@trizum/router-dev`. The PWA calls the router build through a
Vite+ task, so the PWA package filter alone would miss its build tools.
You can reproduce the shard install in a clean checkout.

```sh
vp install --frozen-lockfile --filter root --filter '@trizum/pwa...' --filter '@trizum/router-dev...'
```

The `playwright-image` job in the [CI workflow](../../../.github/workflows/ci.yml)
derives the image tag (`v<version>-noble`) from the `@playwright/test` catalog
entry in `pnpm-workspace.yaml`, and fails if the `playwright` entry differs.
Renovate groups both entries, so a Playwright update moves the image too. Each
shard also checks the installed package against the image's version before
building. See Playwright's [image version guidance](https://playwright.dev/docs/docker#image-tags).

Each shard builds the E2E app, then runs `test:e2e:prebuilt` against that build.
The usual `test:e2e` command builds automatically; to reuse a harness build:

```sh
VITE_E2E_HARNESS=true VITE_APP_DISABLE_SENTRY=true vp run --filter @trizum/pwa build
vp run --filter @trizum/pwa test:e2e:prebuilt e2e/smoke.spec.ts --workers=1
```

Portless starts a fresh `trizum-test` route for each run. A linked worktree
adds its branch prefix. Playwright waits for its own preview to start before
using the URL. If the route is busy, stop the owner or choose a separate
`PORTLESS_PREFIX`. CI uses the same flow over HTTP inside its isolated
Playwright container. Only `PLAYWRIGHT_BASE_URL` selects an existing server.
For local HTTPS, [set up Portless trust](../../../docs/agents/toolchain.md)
before running the suite. Pass Playwright flags directly, without a literal `--` separator. See the
[CI workflow](../../../.github/workflows/ci.yml) and
[Playwright config](../playwright.config.ts) for implementation details.

## Visual parity against main

The separate `test:visual` suite compares ten screens in English and Spanish,
using mobile and desktop viewports in Chromium and WebKit (80 comparisons).
It checks home, party creation, user settings, expenses, balances, party settings,
expense details, the expense form, the payment screen, and the party actions sheet.
The payment fixture includes legacy Bizum details and configured receiving methods;
user settings includes a Bizum row so inline editing is visible in the report.
Spanish uses a second accent hue. Both versions use the same fixture data, clock, fonts,
viewport, locale, and signed-out account response. Both images must stabilize
before comparison, using identical capture settings. CSS transitions are disabled
before opening menus so popover positioning measures the settled trigger. No
product content is masked.

Build an isolated checkout of the desired `origin/main` SHA with
`VITE_E2E_HARNESS=true VITE_APP_DISABLE_SENTRY=true`, then run from this workspace:

```sh
PLAYWRIGHT_REFERENCE_DIR=/absolute/path/to/reference-checkout \
VISUAL_REFERENCE_SHA=<reference-sha> VISUAL_CANDIDATE_SHA=<candidate-sha> \
vp run --filter @trizum/pwa test:visual
```

The command starts separate previews and builds the candidate automatically.
Portless runs the reference under `trizum-reference` using the candidate’s
Portless installation so older reference checkouts also work.
`PLAYWRIGHT_SKIP_BUILD=true` reuses an existing candidate E2E build. An already
running reference deployment can be supplied with `PLAYWRIGHT_REFERENCE_URL` alone,
provided it exposes the E2E harness. Both URLs must use different origins so their
local state is isolated. Keep the reference read-only apart from seeded browser
storage. The reference checkout needs its own `vp install` and dependency builds.

`visual-report/comparison.html` is a standalone before/after report with a screen
selector. `visual-report/index.html` is the detailed Playwright report with failure
diffs and traces. `summary.json` records exact refs and outcomes. The CI workflow
builds current main and uploads `visual-comparison-<attempt>` (reports, traces,
and PNGs) and `visual-pr-report-<attempt>` (data for the PR comment) on success
or failure. Artifacts expire after seven days.

Expected PNGs are captured from the reference during the same run, rather than
committing platform-specific snapshots. The suite is intentionally separate from
normal E2E tests and checks visual parity for refactors: intended design changes
will produce failing comparisons for review. Do not use snapshot update flags to
approve differences in this suite; they must be reviewed against main.

### Reviewing failures in a PR

[Publish Visual Regression Report](../../../.github/workflows/visual-regression-report.yml)
updates one identifiable `github-actions[bot]` comment after each PR run. Only
failed comparisons appear, each in a collapsible section labeled with browser,
viewport, locale, and screen/test. A Markdown table shows the baseline before and
PR after images; a pixel diff appears below when captured. Missing screenshots
are labeled explicitly. The run and downloadable full report are linked. Passing,
cancelled, incomplete, and publication-error runs replace old failure images with
their current status. Outdated heads and older attempts cannot overwrite a newer
report. The report does not approve changes or alter the visual check result.

The publisher runs trusted code from the default branch through `workflow_run`,
without installing dependencies, restoring caches, or executing PR code. It
validates the data-only artifact, restricts image filenames, rejects symlinks and
non-PNGs, and bounds report/image sizes. PR association and current head/attempt
come from GitHub APIs, including for forks with an empty run-to-PR association.
Fork test runs retain read-only permissions and still follow GitHub's contributor
workflow-approval policy. Only the publisher has `actions: read`, `contents: write`,
and `pull-requests: write`. It uses the automatic token; no PAT or new secret is
needed.

Failed PNGs are stored by content hash on the separate
`visual-regression-reports` branch, never on `main` or a PR branch. Comments use
immutable commit-pinned `raw.githubusercontent.com` URLs, with no artifact ZIP
URLs or expiring tokens as image sources. Before commenting, the publisher checks
each URL without authentication for `image/png` and exact bytes. These images
remain publicly readable after the seven-day full-report artifact expires.
Keep this branch/history to retain old comments' images; its deduplicated image
storage grows over time and has no automatic deletion policy. Only PNGs are
published publicly, not traces or HTML from an untrusted PR.

This publication method requires a public GitHub.com repository and repository
rules that permit the automatic token to create/update the report branch and
write PR comments. If publication is denied, the publisher fails visibly and
attempts to replace the old comment with a publication-error notice and run link.
Private repositories need a different public image host; this publisher refuses
to claim private raw URLs will render. The trusted workflow becomes active only
after it lands on the default branch, so its own introduction PR needs a manually
prepared example. Older PR branches also need to incorporate the new reporter
from `main` before they can produce the data artifact. It never publishes from
a PR's untrusted workflow code.

## Visual review gallery

Use the gallery to look at every screen in dark and light mode while changing
styles. It is a review aid, not a test: nothing compares the screenshots.

- `vp run --filter @trizum/pwa review` prints the checkout-specific gallery URL.
  The page updates whenever a screenshot changes. Its Recapture button runs the capture
  suite; with text in the filter box it recaptures only the matching screens.
- `vp run --filter @trizum/pwa review:capture` runs the capture suite alone. Pass
  `--grep <screen id>` to limit it, or `--grep light` for one mode.

Screenshots land in `packages/pwa/visual-review/`, which is not committed.
Captures wait for fonts and two identical frames. Each PNG has a `.png.json`
file with layout measurements. The visual comparison report also shows
these measurements. Gallery findings are advisory. The focused
[layout tests](./visual-qa-guardrails.spec.ts) enforce overflow and clipping
checks at 360 and 390 CSS pixels. Focus ring checks apply to the currently
focused control. Review appearance and motion separately.

The capture suite builds and previews the app like `test:e2e`. Remote
Cloudflare bindings are disabled by default so no credentials are needed.

[`review/screens.ts`](./review/screens.ts) lists the screens and their order, and
[`review/capture.spec.ts`](./review/capture.spec.ts) holds the steps that reach
each one. Adding an entry to the list without its steps is a type error. Each capture
uses a fresh browser context with the requested system color scheme so the
app follows it through Automatic. Only legacy builds need a dark class override.

### Compare three revisions and collect feedback

Keep a private directory outside the checkout. Capture each built revision
into a fresh subdirectory named `main`, `base` or `candidate` by setting
`VISUAL_REVIEW_DIR` to its absolute path for `review:capture`. Keep the same
viewport, clock, theme and fixtures. For older routes, point the current
suite at the original E2E build with `PLAYWRIGHT_BASE_URL` and set
`REVIEW_ORIGINAL=true` to use the alternate steps in
[`original.ts`](./review/original.ts). Use the matching revision's own suite
for legacy screens that it can already reach. Inspect failures and leave
unsupported states absent. A missing image is a gap and a changed PNG
can reflect a generated QR code or text wrapping.

From the workspace root, supply three full Git commit IDs in capture order.

```sh
node packages/pwa/e2e/review/compare.ts "$directory" "$main" "$base" "$candidate"
node packages/pwa/e2e/review/feedback.ts "$directory"
```

For a second review, keep the first candidate captures in a sibling
`previous` directory and pass that candidate's full commit ID as the last
argument to `compare.ts`. Choose **Previous review** to isolate the edits.
The progress bar counts the selected theme independently.

Open the printed private URL. Keep the key and URL private. The server
listens on loopback by default. Only set `REVIEW_HOST` to a trusted private
interface on a trusted network, since the connection uses plain HTTP.
Keep the same directory, host and port across restarts. Rerun the first
command after replacing captures, then reload the tab. Browser storage
keeps local drafts and position. Use **Send feedback** in the sidebar
to submit all unsent decisions across themes and filters to `feedback.json`.
Approval with a note requests minor changes. A note alone requests changes
and counts as reviewed. Empty items without approval remain unreviewed.
Follow `feedback.jsonl` with `tail -F` for the history by theme and screen.
Review changed images again before marking them reviewed. Keep both files
and `.review-key` outside version control.

Run `node packages/pwa/e2e/review/verify.ts "$directory"` on a comparison
that includes the dark Party and Home menus to check the review workflow.
It starts a disposable loopback server and keeps test decisions separate.
