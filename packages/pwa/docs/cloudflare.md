# Cloudflare setup and deployment

This document records how the PWA Worker Cloudflare resources are wired. The
source of truth for account, route, binding, public OAuth identifier, and
observability values is [`../wrangler.jsonc`](../wrangler.jsonc).

## Deployment

Cloudflare deployments are managed by GitHub Actions instead of Cloudflare's
connected repository builds.

- Production deploys run after a changeset release updates the PWA version or
  changelog on `main`.
- For same-repository pull requests, `PWA Preview` uses the
  [app selector](../../../tools/ci/app-selection.mts) to decide whether to
  export flags and deploy a preview. It updates a PR comment with the latest
  preview URL when it deploys. Unrelated changes and temporary Mergify queue
  branches skip both jobs. If a PR drops its last preview-related change,
  the workflow replaces its old link with an outdated notice. PRs that predate
  the selector still get a preview. Retries are grouped by revision so an
  older rerun cannot replace a pending retry of the current commit.

Configure the [GitHub Actions secrets](#github-actions-secrets) before deploying.

## Forced updates

Set `forceUpdateUpToVersion.variations.default` in
[`flagshipStates.ts`](../src/lib/featureFlags/flagshipStates.ts) to an `x.y.z`
version to require updates for web, iOS, and Android clients at that version or
older. Set it back to `""` to turn forced updates off. Disabling the flag
still serves its default variation. [Flag sync](#flag-state-from-code)
applies changes on merge to `main` without a Worker deploy. Keep the registry
fallback empty so a missing flag or a Flagship failure leaves the app usable.
Malformed versions also turn forced updates off.

The update check shares the app's `POST /api/flags` request. The Worker
evaluates the cutoff with the same targeting attributes as other client
flags and includes its own build version as `latestVersion` in the response.
Only a fresh response for the current session can block the app. A cached
cutoff never does. Clients show the screen only when a newer version actually
reaches them. The server never rejects old clients.

Only the launch check can raise the screen, so it doesn't interrupt a session
that is under way. Anything typed in the few seconds before the launch check
finishes is lost when the screen comes up. The launch check waits for the
session and first flag refresh plus the first store check (native) or service worker
update check, including a new worker that is still installing (web). If it
hasn't finished within eight seconds, the app stays usable for the rest of that
session, whatever was known by then. On the web the screen also needs
`latestVersion` to be newer than the client, so a rollback or a redeploy of the
same version blocks nobody. Later checks, when the app returns to the foreground, can only clear
the screen. Offline or failed checks leave the app usable.

The screen depends on how the client updates:

- Web, App Store, and Google Play installs get an Update button.
- Android installs from anywhere other than Google Play are asked to download
  the newest version from wherever they got the app, with a link to GitHub. This
  needs the `@trizum/mobile@<latestVersion>` GitHub release to have an `.apk`
  attached; a release without one blocks nobody.
- iPhones whose iOS is too old for the newest App Store version are asked to
  update iOS first. The device version comes from the WebView user agent; if
  it can't be read, they get the normal Update screen.

Before raising the limit, make sure a newer release is live in the stores
and its APK is attached to the GitHub release. The next flag sync overwrites
manual changes in the Flagship dashboard.

## AI invite browser fallback

`trizum.app` serves both canonical party invites and the AI download/web handoff.
The app links associated with that domain open the party directly when the OS
dispatches the invite to an installed app. Browser requests for an AI invite
redirect to `/party/<id>/continue` on the same host.

## Outbound sync routing

Keep `global_fetch_strictly_public` enabled so outbound requests from
`trizum.app` to `server.trizum.app` follow public routing. Without this flag,
Cloudflare uses a different origin route for requests within the Worker's own
zone. See [Cloudflare's compatibility flag documentation](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#global-fetch-strictly-public).

Verify sync-dependent routes on `trizum.app` after deployment. A personalized
party preview succeeding on the Worker's `workers.dev` hostname does not prove
that the production custom domain can reach sync. Local workerd does not
reproduce Cloudflare's same-zone routing behavior either.

## Analytics proxy

The `SPYCAT` service binding targets the existing InsightFlare Worker in this
account; its name is configured in `wrangler.jsonc`. Keep bootstrap and collection
on this binding so IP-bound tokens and visitor metadata remain consistent.
Local development does not contact it unless a local service is supplied;
analytics remains disabled by default. Verify the binding through a deployed
preview when testing the integration. See [`api/routes/spycat.ts`](../api/routes/spycat.ts).

## Receipt analysis bindings

`AI` runs receipt extraction with Cloudflare's
[`@cf/google/gemma-4-26b-a4b-it`](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/)
vision model, high-detail image input, and strict JSON schema output. The extractor
reads Gemma's chat-completion response and rejects truncated or refused output.
Both modes use one Gemma call. The expense editor skips item transcription.
Full extraction includes item lines by default. See the [receipt API contract](./api.md#receipt-extraction).
Thinking is disabled for direct extraction within the request timeout, and
`store: false` disables optional output storage for distillation or evaluations.
`wrangler.jsonc` supplies the binding; no
client API key is needed. Local Workers AI inference uses Cloudflare resources
and requires `CLOUDFLARE_REMOTE_BINDINGS=true` with a signed-in Wrangler
account. Automated tests inject the provider and never send real receipts to AI.

`IMAGES` prepares the analysis copy from private bytes through the
[Images binding](https://developers.cloudflare.com/images/optimization/binding/).
The Worker accepts an 8 MiB decoded upload, then prepares a JPEG for analysis
capped at 3072 pixels per side and 4 MiB. One smaller encoding is allowed
if needed. The attachment in Automerge is unchanged. This uses transformations,
not hosted Images uploads or public image URLs. Image preparation happens only
after authorization and the existing rate limit. Missing or failed bindings keep
analysis silent through the existing sanitized error path.

Native local Images tests exercise the codec offline with synthetic images.
Tests inject all model responses.

Local Vite development and preview servers disable remote binding connections
by default so local runs, browser tests, and visual checks can boot without
Cloudflare credentials. Set `CLOUDFLARE_REMOTE_BINDINGS=true` when exercising
remote bindings (such as Workers AI) locally. This local-server option does not
remove AI from deployed PR previews or production Workers.

`RECEIPT_RATE_LIMITER` allows ten analysis requests per signed-in account per
minute in each Cloudflare location. This is an approximate abuse limit, not a
global billing quota; see [Cloudflare's rate limiting semantics](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).
Missing bindings, entitlement verification failures, malformed model output, or
inference timeouts fail closed. Gemma extraction has a 45-second timeout. Receipt
responses use `Cache-Control: no-store`; image contents and provider errors are
not logged or stored by this endpoint. The original attachment still follows
the normal Automerge storage and sync path.

## Feature flags (Flagship)

Feature flags are evaluated by Cloudflare Flagship through the optional `FLAGS` binding, using OpenFeature with
`FlagshipServerProvider` from `@cloudflare/flagship/server`. The app never talks
to Flagship: `@cloudflare/flagship/web` would need an API token in the client
bundle, so the app asks the Worker's `POST /api/flags` instead. See the
[feature flags contract](./api.md#feature-flags) for context and privacy rules.

`wrangler.jsonc` binds the `trizum` Flagship app as `FLAGS` (using the binding's
real `app_id`; an unbound environment falls back to registry defaults). Preview
and production deployments share this app. Flags are managed from code, as
described in [Flag state from code](#flag-state-from-code).

Targeting rules can use `targetingKey`, `authenticated`, `platform`,
`appVersion`, `locale`, and `country`. The Worker namespaces `targetingKey`
itself: `user:<userId>` for a signed-in account and `anon:<device key>` for a
signed-out device, so a rule that targets an account must match
`user:<userId>`, and no signed-out caller can produce that value. Signed-out
requests with `DNT: 1` or `Sec-GPC: 1` have no `targetingKey` at all. A
percentage rollout that buckets on the default attribute, `targetingKey`, then
picks a random bucket on every evaluation, so such a request can still land in
the rollout, and its assignment can change from one refresh to the next. A
rollout that buckets on another attribute the request does send, such as
`locale` or `country`, stays stable for it. Context attributes are flat
primitives by design: trizum sends only this documented set. A flag missing
from Flagship serves its default, so create flags before code that reads them
ships, or rely on the default until you do; the sync below creates them for
you. An `object` flag's value must
match the registry entry's schema, or the Worker serves its default with a
`TYPE_MISMATCH` error code.

Local development reads flags from Wrangler's local flag store for the
configured `app_id`, not the remote app, unless the binding sets
`"remote": true`. Manage local flags with the same commands plus `--local`;
they can't run while a dev server for the Worker is running:

```bash
vp exec wrangler flagship flags create c97c000e-bdbe-43d8-a6a0-279aff17c780 newBalances --local
vp exec wrangler flagship flags list c97c000e-bdbe-43d8-a6a0-279aff17c780 --local
```

Automated tests inject a fake `Flagship` binding and never contact Cloudflare.

### Flag state from code

Every flag in `clientFeatureFlags`
([`../src/lib/featureFlags/clientFlags.ts`](../src/lib/featureFlags/clientFlags.ts))
and `serverFeatureFlags`
([`../src/lib/featureFlags/serverFlags.ts`](../src/lib/featureFlags/serverFlags.ts))
exists in Flagship with the state in `flagshipFlagStates`
([`../src/lib/featureFlags/flagshipStates.ts`](../src/lib/featureFlags/flagshipStates.ts)).
A flag without an entry there is enabled with no rules and serves its registry
default: boolean flags get `off`/`on` variations, other types one `default`
variation. An entry sets `enabled`, `variations`, `default_variation`, and
targeting `rules`; its JSDoc shows examples. The state is validated against
the registry and Flagship's rules in `vp run test` and before each sync, so an
unknown key, a variation of the wrong type, or an object value the flag's
schema rejects fails before reaching Cloudflare. So do Flagship's own limits,
such as variation names of 1-64 letters, digits, hyphens, or underscores,
condition strings of at most 256 characters, and `__proto__`, `constructor`,
or `prototype` as a key anywhere in a variation value.

The sync script
([`../scripts/sync-flagship-flags.ts`](../scripts/sync-flagship-flags.ts))
keeps no state: it lists the remote flags, creates missing ones, and replaces
changed ones with a full `PUT`. Remote metadata keys it doesn't own are kept.
It sets `scope` on every flag it syncs, but tags only the flags it creates with
`managedBy: trizum-flagship-sync`: a flag first created in the dashboard is
updated to match code but never claimed, so `--prune` never deletes it. When
the initial listing shows a remote flag whose variations have a different type
from the registry entry, it fails before writing anything: fix or delete that
flag in Flagship, or use a new key. A mismatch that appears only later, when a
flag is re-read after a concurrent `409` or right before its `PUT`, is reported
as a conflict while the other flags keep syncing, and the run still exits
non-zero, so some flags may have been applied by then. Flags in Flagship but
not in code are reported as orphans and left alone.
Rules compare by what Flagship evaluates, so reordered conditions or
`AND`/`OR` clauses and an explicit `targetingKey` rollout attribute don't
cause a write.

Another run can change Flagship between the sync's listing and its writes, so
each write checks the flag again first. A create that finds the key already
taken (`409`) reads the flag and plans it again, or retries the create once if
the flag is already gone by then (`404`); a `409` on that retry fails the sync.
An update re-reads the flag right before its `PUT`, keeping metadata added in
the meantime, and creates it, with the same `409` handling, if it's gone. A
delete re-reads it and skips a flag that is gone or no longer tagged
`managedBy`.

- **Pull request previews** create the flags a PR adds, so the preview can
  evaluate them. A flag `main` already declares is created, if missing, with
  `main`'s state, never the PR's: unmerged state is never published. Changes
  the PR makes to existing flags are production state, so they're reported as
  deferred against the PR's proposed state and not written; the sync's log
  shows them. Two workflows split flag export from flag creation so that, when
  Flagship write credentials are scoped to protected environments (see below),
  PR code never runs with Flagship write access:
  1. [`PWA Preview`](../../../.github/workflows/pwa-preview.yml) runs on the
     pull request, from the PR's own copy of the workflow. Its `export-flags`
     job checks out the PR with no Cloudflare secret, writes its desired flags
     with `--export-desired`, and uploads them as the `flagship-desired-flags`
     artifact, kept for one day. Its `preview` job builds the PR and uploads
     the preview with Wrangler in parallel, using
     `CLOUDFLARE_PREVIEW_API_TOKEN` when set and falling back to
     `CLOUDFLARE_API_TOKEN` whenever `CLOUDFLARE_PREVIEW_API_TOKEN` is unset
     (even if `CLOUDFLARE_FLAGSHIP_API_TOKEN` exists; see below).
  2. [`Flagship Preview Sync`](../../../.github/workflows/flagship-preview-sync.yml)
     runs on `workflow_run` when `PWA Preview` succeeds for a same-repository
     pull request. GitHub always runs a `workflow_run` workflow from the
     default branch, so a PR can't edit this job, even by changing its own
     workflows. It checks out only `main`, downloads the artifact from the
     triggering run, and checks that its branch and commit still match an open
     PR in this repository. Only then does it run `main`'s sync script with
     `--create-only --desired-json`, which validates the file again and reads the account and
     app from `main`'s `wrangler.jsonc`. It installs dependencies without the
     cache, which the PR's jobs can write. Until `main` has the sync script, or
     when the PR exported no flags, it skips with a notice.

  Flags are created after the preview uploads, so a brand-new flag can serve
  its registry default on the preview until this workflow finishes, usually
  within a minute.

  A flag a preview creates for a key `main` doesn't declare is a **draft**,
  tagged `preview: true` next to `managedBy`. No release reads a draft, so its
  type can still change: when a later push changes the type of the PR's new
  flag, the preview deletes and recreates the draft instead of failing on a
  type mismatch. `main`'s sync recreates a draft of another type the same way,
  so an abandoned draft never blocks it. Merging promotes the draft:
  `main`'s sync drops the `preview` marker along with its other changes, and a
  production deploy of a ref that declares it drops only the marker, keeping
  the flag's current state. Before deleting a draft, the sync reads it again
  and leaves it alone if it was promoted in the meantime. A promoted flag, a
  flag created in the dashboard, and, in a preview, any key `main` declares
  keep the type-mismatch guard.

  By default, every Flagship sync and preview job falls back to
  `CLOUDFLARE_API_TOKEN` when the optional dedicated secrets are unset. For
  strict isolation of Flagship write credentials from same-repository PRs:

  1. Keep Flagship write permissions off every repository secret and every
     organization secret shared with this repository (including
     `CLOUDFLARE_API_TOKEN`).
  2. Store every Flagship write credential (`CLOUDFLARE_FLAGSHIP_API_TOKEN`)
     only in protected GitHub Environments, never as a repository or shared
     organization secret (a same-repository PR can still edit its own workflow
     to reference repository and shared organization secrets). Create a
     dedicated `main`-only environment (for example `flagship`) for the sync
     jobs and add `environment: flagship` to `sync-preview-flags` in
     `flagship-preview-sync.yml` and to `sync` (and `dry-run`, unless you store
     a read-only `CLOUDFLARE_FLAGSHIP_READ_API_TOKEN` separately) in
     `flagship-sync.yml`.
  3. Also store `CLOUDFLARE_FLAGSHIP_API_TOKEN` in the `pwa-production`
     environment, keeping `pwa-production` eligible for both `@trizum/pwa@*`
     and `@trizum/mcp@*` release tags plus `main` (for manual
     `workflow_dispatch` runs). `sync-flags` in `pwa-production-deploy.yml`
     references `pwa-production` with `deployment: false` so it uses the same
     approval gate and secrets without recording a deployment before `deploy`
     runs. Do not restrict `pwa-production` to `main` alone, or tag-triggered
     production releases in `release.yml` will be blocked.

  Setting `CLOUDFLARE_PREVIEW_API_TOKEN` to a Wrangler-only deploy token (with
  no Flagship write access) is also recommended to narrow preview permissions;
  whenever `CLOUDFLARE_PREVIEW_API_TOKEN` is unset, `pwa-preview.yml` falls
  back to `CLOUDFLARE_API_TOKEN`, even if `CLOUDFLARE_FLAGSHIP_API_TOKEN`
  exists.

- **Merging to `main`** runs the `Flagship Sync` workflow
  ([`flagship-sync.yml`](../../../.github/workflows/flagship-sync.yml)) when the
  flag files change. It applies the full state, so a PR that only edits
  `flagshipStates.ts` turns a flag on, changes its default, or updates its rules
  without a PWA build or Worker deploy. Every run checks out `main`'s head
  when it starts, not the commit that triggered it, so the last run applies
  the latest state, and re-running an old run never restores an older one.
- **Production deploys** run the create-only sync in the `sync-flags` job of
  [`pwa-production-deploy.yml`](../../../.github/workflows/pwa-production-deploy.yml),
  before the `deploy` job runs `wrangler deploy`, so
  every flag the deployed ref reads exists. They never change the state of
  existing flags, so deploying an older ref can't roll back state merged to
  `main` after it; they only promote drafts the ref declares, or recreate a
  draft whose type the ref changed.
  A ref whose `wrangler.jsonc` has no `FLAGS` Flagship binding reads no flags
  and skips this step; a ref with the binding fails the deploy if its sync
  script is missing or fails.

Every job that writes Flagship (`sync` in `flagship-sync.yml`,
`sync-preview-flags` in `flagship-preview-sync.yml`, and `sync-flags` in
`pwa-production-deploy.yml`) joins the same `flagship-sync` concurrency group
with `cancel-in-progress: false` and `queue: max`. Only one Flagship writer runs
at a time, and every pending writer waits its turn in order instead of GitHub
dropping an older pending run when a newer one queues, so a preview's
create-only run or a production deploy's sync is never discarded by a later
`main` sync, and two writers never interleave their reads and writes. The
production deploy workflow also keeps its own workflow-level `pwa-production`
group, which serializes it with PWA production migrations.

Run the sync locally with a token in `CLOUDFLARE_API_TOKEN`:

```bash
vp run --filter @trizum/pwa flags:sync:dry-run   # print the plan, only GET requests
vp run --filter @trizum/pwa flags:sync -- --create-only
vp run --filter @trizum/pwa flags:sync -- --prune  # also delete managed orphans
vp run --filter @trizum/pwa flags:sync -- --export-desired /tmp/flags.json  # no token
```

`--prune` deletes only flags tagged `managedBy: trizum-flagship-sync` that are
no longer in code. That includes flags created by the previews of pull
requests that are still **open**, not only closed ones: their flags aren't on
`main` yet, so pruning deletes them, and the preview recreates them on its next
push. Flags created in the dashboard are never deleted. Run it from the
`Flagship Sync` workflow's manual dispatch on `main`. The account and app come
from `wrangler.jsonc`; `CLOUDFLARE_ACCOUNT_ID` and `FLAGSHIP_APP_ID` override
them.

The `Flagship Sync` workflow runs only on `main`, so only `main`'s code ever
runs with a Cloudflare token:

- `check-ref` runs first, with no secret and no concurrency group. It compares
  the ref to exactly `refs/heads/main` in the shell, because GitHub's `==` is
  case-insensitive, and fails any other ref at once, so a ref like
  `refs/heads/Main` never receives a token or joins the `flagship-sync`
  group. To
  preview another branch's flag changes, open a PR (Flagship Preview Sync
  reports them as deferred) or run `flags:sync:dry-run` locally.
- `sync` runs on a merge to `main`, or a manual non-dry run on `main`. It is
  this workflow's only job in the shared `flagship-sync` concurrency group,
  and uses
  `CLOUDFLARE_FLAGSHIP_API_TOKEN` when set, and `CLOUDFLARE_API_TOKEN`
  otherwise.
- A manual dry run runs `dry-run`, in a group of its own, against `main`'s
  checkout. It uses the optional `CLOUDFLARE_FLAGSHIP_READ_API_TOKEN` secret
  when set, then `CLOUDFLARE_FLAGSHIP_API_TOKEN`, then `CLOUDFLARE_API_TOKEN`;
  set the first to a token with Flagship read access only.

## D1

The PWA Worker uses Cloudflare D1 for Better Auth data and the cloud-sync party
list document pointer.

MCP party and expense tools do not access D1. Migration
`0008_drop_mcp_operations.sql` removes the retry table introduced by `0007`, which
remains in migration history. Deploy the direct-sync MCP implementation before
applying this removal to a shared environment: older Worker versions still use
the table. The migration drops only MCP operation records and their index; app
accounts, cloud-sync settings, and Automerge groups remain intact.

Create the database with Wrangler, then copy the generated database name and ID
into `wrangler.jsonc`:

```bash
vp exec wrangler d1 create <database-name>
```

Validate migrations locally with the package check task:

```bash
vp run check
```

Apply migrations to the remote database with:

```bash
vp exec wrangler d1 migrations apply DB --remote
```

CI validates migrations as part of `@trizum/pwa#check`. Production releases
apply remote D1 migrations before deploying the Worker. To apply migrations
without deploying, run the `PWA Production Migrations` GitHub Actions workflow
manually and enter the branch, tag, or commit SHA containing the migrations.

## MCP write controls

The `MCP_WRITE_LIMITER` binding allows 60 write-related attempts per minute per
source IP, hostname, and Cloudflare location. Each mutation attempt counts. Cloudflare's rate limiter is approximate and agents sharing an egress IP
share this allowance. Its namespace ID must remain unique to this limiter in the
account. Counters contain no group data and never enter analytics.

MCP has no write tokens, signing secret dependency, operation receipts, or
scheduled cleanup. Missing limiter configuration fails writes closed; read-only
MCP operations remain available. The empty cron list clears the former MCP
cleanup schedule on production deployment.

## Email

The Worker uses the Cloudflare Send Email binding configured in
`wrangler.jsonc`. Change `AUTH_EMAIL_FROM` there if the sending address changes.

## Secrets

Set Worker secrets with Wrangler from `packages/pwa`:

```bash
openssl rand -base64 32 | vp exec wrangler secret put BETTER_AUTH_SECRET
vp exec wrangler secret put GOOGLE_CLIENT_SECRET
vp exec wrangler secret put APPLE_TEAM_ID
vp exec wrangler secret put APPLE_KEY_ID
vp exec wrangler secret put APPLE_PRIVATE_KEY
vp exec wrangler secret put REVENUECAT_SECRET_API_KEY
```

`REVENUECAT_PROJECT_ID` is the non-secret RevenueCat project ID configured in
`wrangler.jsonc`. `REVENUECAT_SECRET_API_KEY` must be a RevenueCat v2 secret key
restricted to `customer_information:subscriptions:read`,
`customer_information:purchases:read`, and
`customer_information:customers:read_write`. The Worker uses it to verify
Premium and request customer deletion before deleting a cloud account. Grant
the customer permission before deploying this change: missing configuration or
permissions block account deletion so the identity remains available for retry.
See [account deletion](./account-deletion.md) for retry behavior and data scope.
The key must never be exposed through `VITE_` variables or committed to the repo.

Google and Apple setup details live in [`oauth.md`](./oauth.md).

### Party Boost sandbox account

`PARTY_BOOST_SANDBOX_USER_ID` optionally identifies one test account by its
immutable Better Auth user ID (also its RevenueCat App User ID). That account
may activate Party Boost with an active, directly owned sandbox Premium
entitlement. Production purchases are checked first; all other accounts still
require production purchases. This value is Worker-only configuration, never a
client-supplied parameter or an email match.

The same rule applies when rechecking a boost's owner on another member's
request. Membership, transfer cooldown, expiry, and revocation rules still
apply. Sandbox boosts use the normal database and benefit the party's members;
use disposable test parties for the audit. Removing this setting and deploying
disables the exception; existing sandbox-only boosts are revoked on their next
server verification. No migration or native rebuild is needed.

### GitHub Actions secrets

Configure these repository or environment secrets:

- `CLOUDFLARE_API_TOKEN`, which also needs `Flagship App Read` and `Flagship
  App Write` on the `trizum` app (or account-wide `Flagship Read` and
  `Flagship Write`) for the flag sync, unless `CLOUDFLARE_FLAGSHIP_API_TOKEN`
  is set
- Optional: `CLOUDFLARE_FLAGSHIP_API_TOKEN` (Flagship read and write, for the
  flag syncs), `CLOUDFLARE_FLAGSHIP_READ_API_TOKEN` (Flagship read only, for
  dry runs), and `CLOUDFLARE_PREVIEW_API_TOKEN` (Worker version uploads only,
  for PR previews). Note that `pwa-preview.yml` falls back to
  `CLOUDFLARE_API_TOKEN` whenever `CLOUDFLARE_PREVIEW_API_TOKEN` is unset,
  even if `CLOUDFLARE_FLAGSHIP_API_TOKEN` is configured, and strict isolation
  from same-repository PRs requires storing every Flagship write credential
  only in protected GitHub Environments (never as a repository or shared
  organization secret). See [Feature flags](#flag-state-from-code).
- `CLOUDFLARE_ACCOUNT_ID`
- `SENTRY_AUTH_TOKEN` for production sourcemap upload

## Observability

Worker Logs and Traces are configured in `wrangler.jsonc`. The Worker also
routes request, auth, and cloud-sync logs through Logtape so local development
and Cloudflare logs use the same logging categories.

`api/log.ts` explicitly selects JSON console output. Each event retains its
console severity and includes `@timestamp`, `level`, `logger`, `message`, and
`properties`. Error properties include their name, message, stack, and causes;
request correlation properties are preserved alongside Cloudflare's invocation
metadata. Browser logging keeps the default developer-console formatter.

To verify a preview deployment, request `/api/health` and inspect its
`Worker request completed` event in Workers Observability. Confirm that the
event contains one JSON message, `INFO` severity, the `trizum.pwa.api.worker`
category, and request method, redacted path, status, and duration properties.
There should be no formatter-generated `%c`/`%o`, CSS styles, or ANSI escapes.
Formatting does not itself redact sensitive values; see the
[logging policy](../../../docs/logging.md).

### Sentry

[`api/sentryWorker.ts`](../api/sentryWorker.ts) configures LogTape for the Worker. The Cloudflare Sentry Vite plugin wraps the
Hono app using options from [`api/instrument.server.ts`](../api/instrument.server.ts) with
[`@sentry/cloudflare`](https://docs.sentry.io/platforms/javascript/guides/cloudflare/).
It captures unhandled Hono errors (excluding expected 3xx/4xx HTTP exceptions),
request traces, and outbound fetch/D1 spans. The SDK flushes through `waitUntil`.
LogTape warnings go to Sentry Logs; errors also create issues. Info request
completion logs remain in Cloudflare. Shared document-ID redaction covers SDK
payloads and the LogTape sink. User identity, headers, bodies, and query
parameters are excluded from SDK data collection.

Production builds use the dedicated `trizum-worker` Sentry project with
`runtime:cloudflare-worker`. Local development disables delivery. Builds also
honor `VITE_APP_DISABLE_SENTRY=true`, keeping CI browser journeys out of Sentry. Worker bindings
configure `SENTRY_DSN` (a public DSN stored in `vars`) and `SENTRY_ENVIRONMENT`; `SENTRY_ENABLED=false` disables
delivery. Set the environment binding to `preview` for preview deployments that
should be distinguished from production. `CF_VERSION_METADATA` identifies the
Worker release. Builds inject debug IDs into both client and Worker output and
upload their source maps when `SENTRY_AUTH_TOKEN` is available.

After deployment, verify traces for `/api/health` in Sentry with the runtime tag.
Exercise a failing dependency on a disposable preview and verify its error issue
and structured log, with document IDs redacted. Local tests do not prove remote
ingestion or source-map upload.

The installed SDK requires `_experimental.autoInstrumentation` and
`_experimental.useDiagnosticsChannelInjection` to enable the Vite plugin
features. Both are enabled explicitly; the plugin is excluded from tests.
`SENTRY_AUTH_TOKEN` remains a CI secret and is never deployed to the Worker.

PR preview deployments set `SENTRY_ENVIRONMENT=preview` and upload source maps
using the CI token. `POST /api/observability-check` emits a warning and throws a
fixed test error in that environment, exercising Hono error capture without
accessing user data or external services. It returns 404 in other environments.
