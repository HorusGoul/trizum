# @trizum/server

## 2.0.6

### Patch Changes

- Updated dependencies [[`8c1652a`](https://github.com/HorusGoul/trizum/commit/8c1652a6c239a94cb044e90b85b917572f1762a9)]:
  - @trizum/logging@1.1.4

## 2.0.5

### Patch Changes

- Upgrade the sync server to Node.js 26.15.1 to fix critical memory corruption in `JSON.parse()` (CVE-2026-143945).

## 2.0.4

### Patch Changes

- [#634](https://github.com/HorusGoul/trizum/pull/634) [`f01fb5d`](https://github.com/HorusGoul/trizum/commit/f01fb5d7258c5b172496786204f1ea19fec71f6e) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Report storage operations, sync traffic, Automerge latency, active connections, and process memory as Sentry metrics for production monitoring.

## 2.0.3

### Patch Changes

- Updated dependencies [[`79ba6d5`](https://github.com/HorusGoul/trizum/commit/79ba6d50fa38f8474289354a5daa361f2b3a0ed7)]:
  - @trizum/logging@1.1.3

## 2.0.2

### Patch Changes

- [#620](https://github.com/HorusGoul/trizum/pull/620) [`ac0c591`](https://github.com/HorusGoul/trizum/commit/ac0c59160b41b78feb4b8b7655fd4b678c6a7abb) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Preserve Sentry initialization in production server bundles so error reporting is enabled when SENTRY_DSN is configured.

- [#626](https://github.com/HorusGoul/trizum/pull/626) [`e8acda9`](https://github.com/HorusGoul/trizum/commit/e8acda963d9cc5e6f3c9cec6032a83cf73f83604) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Send warning and higher log records to Sentry in the PWA and sync server. Preserve severity and document-ID redaction; warnings appear in Sentry Logs, while errors and fatal records also create issues.
- Updated dependencies [[`e8acda9`](https://github.com/HorusGoul/trizum/commit/e8acda963d9cc5e6f3c9cec6032a83cf73f83604)]:
  - @trizum/logging@1.1.2

## 2.0.1

### Patch Changes

- [#614](https://github.com/HorusGoul/trizum/pull/614) [`7f7eed0`](https://github.com/HorusGoul/trizum/commit/7f7eed0ed2b6d02bb18d84588c85ea2d01fb1c4e) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Prevent incomplete receipt syncs from crashing the server after a document readiness timeout. Add structured diagnostics for sync connections, large messages, and slow or failed storage operations to investigate interrupted uploads without logging receipt contents.

## 2.0.0

### Major Changes

- [#521](https://github.com/HorusGoul/trizum/pull/521) [`66cdc73`](https://github.com/HorusGoul/trizum/commit/66cdc73e45167f91b9d7b5a39c6af10d265cfbeb) Thanks [@renovate](https://github.com/apps/renovate)! - Require Node.js 26 for server development and deployment, aligning the workspace
  engine, CI runtime, Node types, and Docker stages. Replace the removed TypeScript
  transform flag with native type stripping and erasable server syntax.

### Patch Changes

- Updated dependencies [[`08fba3d`](https://github.com/HorusGoul/trizum/commit/08fba3deef81408300c7075c0e041762911a74c1)]:
  - @trizum/logging@1.1.1

## 1.0.4

### Patch Changes

- [#489](https://github.com/HorusGoul/trizum/pull/489) [`786fe83`](https://github.com/HorusGoul/trizum/commit/786fe8340495c8799d84031fc65da09af2bfcac0) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Fix server releases by including dependency patches and all workspace manifests in the Docker build, and packaging the current Sentry native profiler with its resolved dependencies.

## 1.0.3

### Patch Changes

- [#457](https://github.com/HorusGoul/trizum/pull/457) [`ed5912f`](https://github.com/HorusGoul/trizum/commit/ed5912fa301dac4cfe85f22a59d9defd2a67bf77) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Redact Automerge document IDs from direct and automatic Sentry errors,
  breadcrumbs, structured logs, and traces in the browser and sync server.
  Preserve error classification, stack locations, and trace correlation.

- [#455](https://github.com/HorusGoul/trizum/pull/455) [`46c6f53`](https://github.com/HorusGoul/trizum/commit/46c6f53ca280f0ac09648ddb41ce3a787b776268) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Redact Automerge document IDs before logs reach console or monitoring sinks,
  including nested error causes and stacks, while preserving diagnostic context.
  Remove the document ID from cloud-sync success logs.

  Fixes [#452](https://github.com/HorusGoul/trizum/issues/452).

- Updated dependencies [[`ed5912f`](https://github.com/HorusGoul/trizum/commit/ed5912fa301dac4cfe85f22a59d9defd2a67bf77), [`a637690`](https://github.com/HorusGoul/trizum/commit/a63769028e562dcf4f0a190ff5e9521b8190b470), [`46c6f53`](https://github.com/HorusGoul/trizum/commit/46c6f53ca280f0ac09648ddb41ce3a787b776268)]:
  - @trizum/logging@1.1.0

## 1.0.2

### Patch Changes

- [#188](https://github.com/HorusGoul/trizum/pull/188) [`96d0a3e`](https://github.com/HorusGoul/trizum/commit/96d0a3e1cf81af575e7e236e466baab0c5524499) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Fix the server Docker image build so releases can install workspace dependencies before packaging the runtime.

## 1.0.1

### Patch Changes

- [#187](https://github.com/HorusGoul/trizum/pull/187) [`dc995e8`](https://github.com/HorusGoul/trizum/commit/dc995e853ed868fb32884aa409d0c20315cc6ccc) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Server releases through CI

- [#186](https://github.com/HorusGoul/trizum/pull/186) [`7426462`](https://github.com/HorusGoul/trizum/commit/7426462ad902cd6fe7edb2c66fd027ddb2aade0d) Thanks [@HorusGoul](https://github.com/HorusGoul)! - Update Automerge runtime dependencies to the latest published patch releases.

## 1.0.0

### Major Changes

- bc9e06d: Bumping to 1.0.0
