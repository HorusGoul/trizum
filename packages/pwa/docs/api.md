# First-party API

[Back to package overview](../README.md). Read when changing Worker routes, HTTP clients, or request-scoped Automerge access.

- [`api/contracts`](../api/contracts) declares validated HTTP routes and their
  OpenAPI metadata. The Worker publishes the resulting OpenAPI 3.1 document at
  `/api/openapi.json`.
- [`api/automergeDocuments.ts`](../api/automergeDocuments.ts) owns request-scoped
  Worker document reads and writes. Its `AutomergeDocuments` object initializes
  one repo on the first `read` or `change`, shares it across operations, and
  only syncs explicitly requested documents. The timeout starts with the first
  operation and applies to subsequent operations in that request.
- [`api/automergeDocumentsMiddleware.ts`](../api/automergeDocumentsMiddleware.ts)
  supplies that object as `c.get("documents")` and closes it when the handler
  finishes. Register it on routes that need sync, then pass the object into
  domain functions. Unused objects open no connection. Reads return snapshots;
  `change` waits until the connected sync peer acknowledges the changes before
  request cleanup. This confirms receipt, not a durable storage flush.
- [`src/lib/trizumApiClient.ts`](../src/lib/trizumApiClient.ts) is the typed
  first-party client. UI code should call its domain methods instead of issuing
  raw requests to Worker routes.

The first-party contract covers Party Boost, receipt extraction, Cloud Sync settings, Tricount
imports, [feature flags](#feature-flags), and the public app config used for [forced updates](./cloudflare.md#forced-updates). Shared runtime schemas live in `src/lib/api`; route definitions live in
`api/contracts`. Cloud Sync's cache helpers retain the v1 local storage format
and signed-out read behavior while delegating HTTP to the client. Tricount keeps
its existing preview/production host selection and plain-text missing-key error.
Both migrated routes validate successful responses before sending them, and the
client validates incoming payloads before they reach app state. Unexpected Cloud
Sync failures use the documented JSON 500 response.

The endpoint audit excludes Better Auth (owned by its auth client), health and
OpenAPI discovery (not consumed by app code), static assets, HTML/social previews,
and third-party requests such as Tricount's upstream API and attachment downloads.

The Worker also mounts the agent-facing MCP protocol at `/api/mcp`. It has its
own schemas, Origin policy, and stateless transport, separate from the
first-party OpenAPI contract. See the [MCP package](../../mcp/README.md) for tools,
shared-link access, retry semantics, and ChatGPT setup.

## Receipt extraction

`POST /api/premium/receipts` takes `{ partyDocumentId, image, locale }`, where `image`
is a base64 JPEG, PNG, or WebP data URL (at most 8 MiB decoded). It requires a
signed-in party member and an authoritative active Party Boost, including a fresh
check of the boost owner's Premium and membership. The shared Automerge boost
cache cannot authorize the request. Other party members do not need Premium.

After authorization and rate limiting, the Worker uses the private `IMAGES`
binding to validate the raster dimensions and prepare one JPEG for analysis,
with a five-second preparation deadline.
The first pass preserves aspect ratio without cropping or upscaling, limits the
long edge to 3072 pixels, and uses quality 85 with a white background and a single
frame. If its encoded output exceeds 4 MiB, one retry uses a 2048-pixel edge and
quality 80, starting from the original source again. Output is read with a byte
limit and its actual dimensions/format are checked before inference. Sources
above 12,000 pixels on either side or 100 megapixels are rejected. The normalized
analysis image is not uploaded to hosted Images, cached, or written to Automerge;
the stored attachment keeps its existing processing and sync behavior.

`includeItems` defaults to `true` for full extraction. The expense editor sends
`includeItems: false` for suggestions. A single Gemma call reads the printed
final amount, currency, evidence, merchant and one short category title in the
receipt language. The Worker returns an empty `items` array. The prompt omits
the party currency and app language. This path has no independent image
verification, retry or fallback model.

The Worker normalizes printed decimal commas and periods without rounding.
It accepts grouped thousands with a decimal part (such as `1.240,50`), space
grouping, and groups of three separated by periods or commas without a decimal
part only for Indonesian rupiah. It omits ambiguous totals. A missing or
unsupported currency, missing evidence, a conflicting printed marker, or a
bare shared symbol such as `$` or `¥` suppresses the total and currency evidence.
The editor can still offer the title and merchant. Contextual evidence comes
from Gemma and can be wrong, so users review suggestions before applying them.

The response has `merchantName`, `titleSuggestions`, `total`, `currency`, `currencyEvidence`, `currencyEvidenceSource`, and `items`. Each item has
`name`, `quantity`, `unitPrice`, and `lineTotal`. Monetary values are decimal
strings in major currency units. Quantities preserve the printed text and units;
missing fields are `null`, and unreadable items produce an empty array. The
extraction prompt requests the final printed total including tax and discounts,
never tendered cash, change, or an inferred sum. Currency is a best-effort ISO code.
Printed codes and unambiguous markers take priority. For full extraction, the models combine
visible address, country/region, postcode, phone prefix, tax identifiers, web
domain and language clues to distinguish plausible currencies. Shared languages
need corroborating clues; a strong locale association can support a likely
default when nothing contradicts it. There is no hardcoded country/language
mapping. `currencyEvidenceSource` distinguishes `printed` from `context`, and
`currencyEvidence` explains the decisive receipt cues. Unsupported or conflicting
inferences remain null.

For full extraction, Gemma extracts the candidates, then `@cf/cloudflare/clef` compares them with the
same prepared image. The verifier scores the merchant, each proposed title, the
final total, currency plus its printed or contextual evidence, and the item lines independently
as supported, unsupported, or unclear. Suggestions retain a strictly winning supported decision; model scores are not
interpreted as calibrated accuracy percentages or compared to a near-certainty
cutoff. Printed markers still undergo deterministic matching; contextual
inferences must be supported independently by Clef against the image. These
policies still need receipt-specific accuracy evaluation. Unverified fields are
removed; rejecting an extracted currency also removes its total to prevent
falling back to a party-currency amount. If verification fails or times out, the
whole request fails quietly through the existing sanitized error path. Clef has
an eight-second timeout after the bounded extraction pass. Empty extraction
results skip verification. Neither image contents nor verifier scores are logged.

`Server-Timing` reports numeric durations in milliseconds for session lookup,
access checks, party reads, image preparation, extraction, and verification.
Timed analysis stages report elapsed time even on failure; stages not reached
are omitted. The
header contains fixed stage names and durations only, without receipt data,
identifiers, or provider errors. It can be inspected in browser developer tools
to distinguish inference latency from authorization and image preparation.

In full extraction, both models receive the party currency read from the already authorized party
document. Their prompts explicitly use it only for verification and prohibit
defaulting, guessing, or converting to that currency.

Full extraction returns up to three short activity titles in `titleSuggestions`, grounded in the
receipt's items or clear context. The prompt requests the first title in the
receipt's predominant language when identifiable, followed by an app-language
alternative if different (`en` or `es`; omitted locale defaults to English).
For a Spanish coffee receipt in an English app, choices can be “Cafetería”,
“Coffee”, and “Cafés”. An unclear receipt language falls back to the app language.
The model should offer multiple useful choices when supported, without padding
with duplicates or invented context. The first title is the default suggestion;
the original merchant is retained separately as the last fallback. Unsupported
activity titles are omitted, and no model confidence percentages are shown.
The sheet offers distinct activity titles and the merchant as horizontally
scrollable choices. The chosen title is read-only until accepted into the draft.

For meal titles, the full extraction prompt considers the printed transaction time and location
alongside the purchased items. It prefers neutral item or category titles when
context is unclear or the meal would be implausible locally; a Spanish receipt
for coffees at 18:00 should suggest coffee rather than breakfast. Upload time
and the app language do not establish when or where the purchase happened.

New attachments are analyzed from their locally prepared image while Automerge
sync continues. Suggestions stay local to the editor. Accepting selected fields
updates the draft; saving the expense uses the existing write path. The first
version offers title, total, and an explicit expense-currency choice, preserving
fields edited during processing. A currency change is offered only for a supported
currency different from both the party and the current expense. Explicit printed
codes and known markers are matched literally; contextual inferences carry their
own source and evidence explanation in the API response. Bare shared symbols are not treated as explicit currency,
and the app language and party currency are never evidence of the receipt's
currency. Currency rejection still suppresses its associated total to avoid
applying that number as a party-currency amount.
The currency choice starts selected and shows a compact Currency label with the
target currency code and name. Deselecting the currency disables its foreign total; applying that total
requires accepting its currency too. Accepting the switch changes this expense only, using the
same reference-rate lookup and conversion path as the editor currency selector.
The user reviews the rate in the editor; a missing rate remains unset for manual
entry. Totals in an already selected foreign currency retain its existing rate.
Declining the switch cannot apply the foreign total as a party-currency amount.
Unrepresentable precision remains blocked. Removing a receipt, changing currency,
or leaving the editor discards late results.
Analysis runs without loading or error toasts. Each photo has an inset gradient
border with a circling highlight until its request finishes or times out;
reduced motion uses a static border. The animation rotates only the gradient
behind a fixed border mask, so it stays inside the thumbnail bounds.
Failures and receipts with no applicable title, total, or currency change produce no sheet
and leave attachments and manual expense entry usable. Matching values, manual
edits protected since upload, and totals that cannot be applied are filtered
before display. Unusable queued results do not prevent later useful suggestions
and do not emit a user-discard event.

## Feature flags

Flags are declared once in [`src/lib/featureFlags/clientFlags.ts`](../src/lib/featureFlags/clientFlags.ts)
(or [`src/lib/featureFlags/serverFlags.ts`](../src/lib/featureFlags/serverFlags.ts) for Worker-only flags)
with a type (`boolean`, `string`, `number`, or `object`), a default, and a description.
An `object` flag also declares a Zod `schema` for a JSON object; its TypeScript type
comes from the schema, and an evaluated value that fails it (an array, a wrong
field type, a missing field) or makes it throw falls back to the default with
`TYPE_MISMATCH` on the Worker and in the app, whichever OpenFeature provider the app
uses. The value served is the schema's output, so it is typed by `z.output` and any
`.default()`, `.catch()`, or stripped key applies. The Worker sends that output and
the app parses it again, live and from the cache, so the schema must be idempotent:
an output that isn't JSON, or that changes when parsed again (such as
`.transform((s) => s * 1000)`), is a `TYPE_MISMATCH`, and a default that fails
these rules throws when the registry is defined. Convert units where a value is
read. The app validates each value it receives once. Object defaults and evaluated object
values are deeply frozen, so copy one before changing it.
`clientFeatureFlags` is the allowlist the app may read; flags only Worker code
reads go in `serverFeatureFlags` in [`src/lib/featureFlags/serverFlags.ts`](../src/lib/featureFlags/serverFlags.ts)
and never reach a client. Read a client flag with `useFeatureFlag(key)` or
`useFeatureFlagDetails(key)` from [`src/hooks/useFeatureFlag.ts`](../src/hooks/useFeatureFlag.ts);
both are typed by the registry. Worker routes evaluate server flags with
`createFeatureFlagEvaluator(env.FLAGS).evaluate(key, definition, context)`.
Cloudflare setup is in [Feature flags (Flagship)](./cloudflare.md#feature-flags-flagship).

`POST /api/flags` takes `{ context: { platform, appVersion?, locale?, targetingKey? } }`
and returns `{ userId, flags }`. `userId` is the account the Worker verified from
the session, or `null` when signed out. Every client flag has a `value` and an
optional `variant` and `reason`; a failed evaluation returns the registry default
with `reason: "ERROR"` and an OpenFeature `errorCode` (such as `FLAG_NOT_FOUND`,
`TYPE_MISMATCH`, `PARSE_ERROR`, or `GENERAL`), never a provider message. A `reason: "ERROR"`
without an `errorCode` is treated as a `GENERAL` failure. Each flag is validated
on its own, on the Worker and in the app's client, so one malformed result or a
schema that throws never fails its siblings. The
request cannot name flags: the Worker always evaluates the whole client registry
and nothing else. Unknown context attributes, an empty body, and malformed JSON
return 400, a body that isn't `application/json` (optionally with parameters
such as `charset`; suffixed types such as `application/problem+json` included)
returns 415, and an unexpected failure returns 500, all as `{ error }`. Every response, errors included, is `Cache-Control: private, no-store`.

The Worker builds the Flagship context itself:

- `targetingKey` is namespaced by the Worker, never by the client:
  `user:<userId>` for the session's verified account, and `anon:<key>` for the
  device key a signed-out client sends. Because the prefix is added server-side,
  a signed-out caller that submits an account's ID gets `anon:<that ID>`, never
  `user:<that ID>`. A client cannot send a user ID, and its `targetingKey` is
  used only while signed out.
- A signed-out request with a `DNT: 1` or `Sec-GPC: 1` header has no
  `targetingKey`, whatever the body sends, using the same check as the analytics
  proxy. A signed-in account still targets by `user:<userId>`.
- `authenticated`, `platform`, and the validated `appVersion` and `locale` hints.
- `country` from Cloudflare's `request.cf.country`, never from the client.

Signed out, the app sends a random device key kept in local storage. While the
browser sends Do Not Track or Global Privacy Control, it sends none, deletes any
stored key, drops snapshots evaluated with it, and discards a keyed response that
lands after the signal appears, erasing the key and keyed snapshot as soon as that
response settles. This cleanup runs even with an empty client registry, so a key
or snapshot stored by an earlier build is still removed. Party and document IDs are never part of a flag
context. A missing `FLAGS` binding, a binding error, a flag not created in
Flagship, or a value of the wrong type or shape resolves to the registry default.
Logs name only the flag key and error code. If the session check fails, the Worker
returns 503 instead of anonymous flags and logs a fixed `session_lookup_failed`
reason, never the error: Better Auth's database errors can carry bound SQL
parameters such as the session token. For the same reason, the Worker's Better
Auth logger writes every entry with a fixed message and keeps only error names,
codes, numbers, and booleans from the arguments Better Auth passes it, including
the first, where Better Auth can pass raw database messages and errors.

The app's OpenFeature provider,
[`TrizumFeatureFlagsProvider`](../src/lib/featureFlags/trizumFeatureFlagsProvider.ts),
uses the authenticated client transport, so cookies on the web and native
bearer tokens both apply. It keeps the last validated response per account (or
signed out) in local storage under `trizum.feature-flags.v2.<session>`, together
with the targeting it was evaluated for: the app version, platform, language, and
whether it was keyed by the device (and by which device key), signed out under a
privacy signal, or for an account. A keyed snapshot is never served once its device
key is missing or replaced. It reads the snapshot synchronously only while all of those still match,
so the first render works offline, one account never sees another's flags, and an
upgrade or language change serves defaults until its own refresh lands. Values from
local storage report the `CACHED` reason; failed evaluations, including a value that
fails its registry entry (`TYPE_MISMATCH`), are kept in memory with their error code
but never stored. A response is applied only if its `userId`
is exactly the account the app asked for (`null` when signed out), so an expired
cookie or another tab's sign-in never writes into this account's snapshot.
Refreshes run in the background with a ten-second timeout on launch, on session,
language, or version changes, and on returning to the foreground at most every
five minutes. A newer refresh cancels an older one, and `ConfigurationChanged` is
emitted for each flag whose effective value (compared structurally), variant,
reason, or error code changed. Until the session check has finished and found nobody signed in (while it is
loading, failed, or skipped because the device is offline), with no remembered
account, flags use their defaults and no request is made. With an empty client
registry, the provider stores nothing, creates no device key, and never calls the
Worker.

[`FeatureFlagsProvider`](../src/components/FeatureFlagsProvider.tsx) registers the
provider under the `trizum` OpenFeature domain in a layout effect, so a render React
abandons never leaves it bound, and renders its children, wrapped in
`@openfeature/react-sdk`'s `OpenFeatureProvider`, in the same commit, before paint.
The typed hooks are that SDK's own hooks with the registry default, read through the
same domain client, so OpenFeature hooks, readiness (`PROVIDER_NOT_READY` until that
provider's own `initialize` settles, even if a replaced provider's settles first;
`PROVIDER_FATAL` stays fatal through context changes), error handling, and update
timing are identical to a stock `useFlag` or `useBooleanFlagValue` read on every
commit. The one intended exception is the commit right after a mounted typed hook
switches to another flag key: a stock hook still returns the previous key's details
then, while the typed hook evaluates the new key at once through the same client,
since the previous key's value may have another type and would read as a false
`TYPE_MISMATCH`. A new context, provider, or domain is applied in a layout effect.
With a synchronous `onContextChange`, as the app's provider has, the
`ContextChanged` event it emits updates every flag hook in a synchronous re-render,
so the previous session's or language's flags are never painted, though the first
commit of a switch, and its passive effects, can still see them; a hook that a
locale-aware descendant mounts during that commit gets that synchronous
`ContextChanged` event replayed when it subscribes. With an asynchronous
`onContextChange`, OpenFeature marks the provider `RECONCILING` while reconciling
and emits `ContextChanged` only once all pending context changes have settled
(for overlapping async changes, `@openfeature/web-sdk` sets status back to
`READY` when the first fulfills, or `ERROR` if it rejects, while holding
`ContextChanged`—or `Error` if the last rejects—until all pending changes
finish; no replay is emitted while reconciling, and what hooks resolve meanwhile
depends on the provider, because OpenFeature stores the new context immediately
when `setContext` starts). Tests and development can render `FeatureFlagsBoundary` with any OpenFeature provider,
such as `InMemoryProvider`, and an injected registry through
`createFeatureFlagHooks(registry)`.

## Exchange rates

`GET /api/exchange-rates?base=<party currency>` is public and returns daily reference rates quoted per unit of the party currency
from [Frankfurter](https://frankfurter.dev/), including each quote's publication
date. The Worker validates upstream data, uses one Cloudflare Cache API key per validated base currency
for six hours, and falls back to the bundled snapshot for five minutes when the
upstream request fails. It needs no API key or KV binding. The typed client's
`exchangeRates.get(partyCurrency)` method uses the public transport, including on mobile.

The expense editor rebases the compact seed in `src/lib/exchangeRatesSnapshot.json` to the
party currency, overlays validated rates from `trizum.exchange-rates.v1.<currency>`
in local storage, and refreshes
on mount, reconnect, and every six hours while open. Newer publication dates win
per currency, so a fallback response cannot replace newer stored rates. Missing
pairs require a manual rate. These are daily reference rates, not card settlement
rates; the editor prefills an editable rate. For foreign expenses, the original amount
and a styled read-only converted total share the first row, with the rate and
currency selector below. The total updates while typing in the calculator.

An expense's optional `originalAmount` stores `{ amount, currency }`, and
`exchangeRate` stores party-currency units per original-currency unit. Both
amounts use the app's existing hundredths convention, including currencies such
as JPY. Conversion uses scaled integer arithmetic and half-even rounding. The
converted total remains in `paidBy`, and exact shares remain in party currency.
Rate refreshes never recalculate saved expenses or replace an editor's chosen
rate. Tables and refreshes are isolated by party currency; responses for another
base are rejected. The editor inverts a quote to convert a foreign amount into
the party currency. Tricount imports preserve `amount_local` and `exchange_rate` as metadata;
the already-converted `amount` and allocations remain authoritative.
