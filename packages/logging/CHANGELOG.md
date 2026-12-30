# @trizum/logging

## 1.1.4

### Patch Changes

- [#821](https://github.com/HorusGoul/trizum/pull/821) [`8c1652a`](https://github.com/HorusGoul/trizum/commit/8c1652a6c239a94cb044e90b85b917572f1762a9) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Redact document IDs in percent-encoded URLs, and keep the name and message of browser errors such as `QuotaExceededError` in logs and error reports

## 1.1.3

### Patch Changes

- [#631](https://github.com/HorusGoul/trizum/pull/631) [`79ba6d5`](https://github.com/HorusGoul/trizum/commit/79ba6d50fa38f8474289354a5daa361f2b3a0ed7) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Capture Cloudflare Worker errors, warning logs, and request traces in Sentry with privacy filtering and source maps.

  Redact password-reset credentials from telemetry paths, including automatic request spans and breadcrumbs.

## 1.1.2

### Patch Changes

- [#626](https://github.com/HorusGoul/trizum/pull/626) [`e8acda9`](https://github.com/HorusGoul/trizum/commit/e8acda963d9cc5e6f3c9cec6032a83cf73f83604) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Send warning and higher log records to Sentry in the PWA and sync server. Preserve severity and document-ID redaction; warnings appear in Sentry Logs, while errors and fatal records also create issues.

## 1.1.1

### Patch Changes

- [#550](https://github.com/HorusGoul/trizum/pull/550) [`08fba3d`](https://github.com/HorusGoul/trizum/commit/08fba3deef81408300c7075c0e041762911a74c1) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Remove console CSS formatting from Sentry breadcrumbs while preserving diagnostic arguments and document-ID redaction.

## 1.1.0

### Minor Changes

- [#476](https://github.com/HorusGoul/trizum/pull/476) [`a637690`](https://github.com/HorusGoul/trizum/commit/a63769028e562dcf4f0a190ff5e9521b8190b470) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Add privacy-aware InsightFlare pageviews and feature usage events with an immediate Settings opt-out. Honor browser privacy signals, redact all dynamic route identifiers, and exclude personal and financial data from analytics payloads.

  Cover group management, expenses and templates, imports, sharing, editing tools, cloud accounts, and Premium flows with documented custom events. Distinguish successful operations from external-flow requests, cancellations, and failures.

  Buffer sanitized startup events briefly until preferences load. Sync a random telemetryId with the party list and reuse it for analytics, Sentry, and PWA logs, honoring opt-out and browser privacy signals. Disclose cross-device correlation in the privacy policy.

  Proxy analytics through trizum's API with a Cloudflare service binding, preserving visitor metadata and supporting native CORS with readable responses.

  Keep the Settings analytics description concise and preserve bottom spacing above device safe areas.

### Patch Changes

- [#457](https://github.com/HorusGoul/trizum/pull/457) [`ed5912f`](https://github.com/HorusGoul/trizum/commit/ed5912fa301dac4cfe85f22a59d9defd2a67bf77) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Redact Automerge document IDs from direct and automatic Sentry errors,
  breadcrumbs, structured logs, and traces in the browser and sync server.
  Preserve error classification, stack locations, and trace correlation.

- [#455](https://github.com/HorusGoul/trizum/pull/455) [`46c6f53`](https://github.com/HorusGoul/trizum/commit/46c6f53ca280f0ac09648ddb41ce3a787b776268) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Redact Automerge document IDs before logs reach console or monitoring sinks,
  including nested error causes and stacks, while preserving diagnostic context.
  Remove the document ID from cloud-sync success logs.

  Fixes [#452](https://github.com/HorusGoul/trizum/issues/452).
