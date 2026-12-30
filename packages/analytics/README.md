# @trizum/analytics

Privacy-aware InsightFlare pageviews and custom events. This package owns the
outbound data boundary and transport; the PWA owns configuration and profile
lifecycle.

## Sources of truth

- [Event catalog](./src/events.ts): approved names and trigger meanings.
- [Client](./src/index.ts) and [privacy helpers](./src/privacy.ts): buffering,
  cancellation, payloads, and redaction. [Tests](./src/index.test.ts) cover these
  boundaries.
- [PWA integration](../pwa/src/lib/analytics.ts): endpoint, build flags,
  preferences, connectivity, and profile switching.
- [Anonymous server events](./src/server.ts): MCP action payloads and InsightFlare
  transport, with [Worker integration](../pwa/api/mcp/analytics.ts) owning the
  binding, environment gates, and request privacy signals.
- [First-party proxy](../pwa/api/routes/spycat.ts): upstream forwarding and header filtering.
- [Telemetry integration](../pwa/src/lib/telemetry.ts): shared identity and Sentry
  privacy handling.
- [Analytics-events skill](../../.agents/skills/analytics-events/SKILL.md):
  instrumentation workflow and privacy rules for new features.
- [Package tasks](./vite.config.ts): build, check, and test commands.

## Design rationale

InsightFlare's SDK collects raw URLs without a pre-send redaction hook, so we
parse its bootstrap as text and send sanitized payloads ourselves. This depends
on an internal protocol: when upgrading the deployment, check the upstream
[SDK](https://github.com/RavelloH/InsightFlare/blob/main/packages/sdk-browser/src/features/lifecycle.ts),
[bootstrap endpoint](https://github.com/RavelloH/InsightFlare/blob/main/src/lib/edge/collector/script-endpoint.ts),
and [collector](https://github.com/RavelloH/InsightFlare/blob/main/src/lib/edge/collector/collect.ts).
Never fall back to executing the remote SDK.

The browser reports elapsed visit time through `leave` on route changes and
page exits. Visibility updates let InsightFlare finalize a backgrounded visit
when the browser never delivers `pagehide`. These records reuse the sanitized
pageview context. Both v6 (token) and v7 (tokenless) use the configured
`/collect` endpoint, ignoring any endpoint in the script.

Custom events carry no properties, except that the events listed in
`analyticsEventsWithAppContext` send the app version and platform. The forced
update events need them to tell which builds are being blocked. The client checks
both values against a fixed format before sending and drops anything else.

Browser acquisition attribution accepts only the fixed labels in
[`campaign.ts`](./src/campaign.ts). The client reconstructs the three approved
UTM fields; it never forwards a raw query string. Attribution stays in memory
through party-join redirects, is attached to visit snapshots, and is cleared when
collection is disabled or profiles change. It does not track an invite or restore
party context after installing an app.

The first-party proxy handles native CORS. A Cloudflare service binding preserves
the client IP and location metadata that public cross-zone fetches can replace;
bootstrap and collection must use the same forwarding path for IP-bound tokens.

The synced `telemetryId` is random rather than derived from a document ID because
document IDs grant sharing access. It enables pseudonymous cross-device
correlation, not anonymity. Concurrent offline migrations can temporarily produce
different IDs before Automerge converges.

MCP server events use a separate anonymous path through this package. They have
no human identity or properties, use a fixed synthetic service visitor, and
never receive tool arguments or request metadata. The package shares a synthetic
visit and bootstrap configuration for five minutes per live server client, including in-flight
bootstrap. These `/api/mcp` visits describe service activity and must be excluded
from human pageview/unique-visitor reports; custom events provide action counts.
See [the PWA integration guide](../pwa/docs/analytics.md) for collection gates.
