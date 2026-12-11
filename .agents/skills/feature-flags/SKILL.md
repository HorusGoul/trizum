---
name: feature-flags
description: Create, configure, toggle, or consume OpenFeature + Cloudflare Flagship feature flags in trizum. Use when adding a new flag, changing a flag's state or targeting rules, or reading a flag in React or Cloudflare Worker code.
---

# Feature Flags

trizum evaluates flags on the Cloudflare Worker (`env.FLAGS` via `@cloudflare/flagship/server`) and serves allowlisted client flags to the PWA over `POST /api/flags`. Never use `@cloudflare/flagship/web` in client code.

## 1. Declare the flag

Pick one registry (never put Worker-only flags in the client registry):

- **Client-visible (React + Worker):** add an entry to `clientFeatureFlags` in [`packages/pwa/src/lib/featureFlags/clientFlags.ts`](../../../packages/pwa/src/lib/featureFlags/clientFlags.ts).
- **Worker-only:** add an entry to `serverFeatureFlags` in [`packages/pwa/src/lib/featureFlags/serverFlags.ts`](../../../packages/pwa/src/lib/featureFlags/serverFlags.ts).

Supported types are `"boolean"`, `"number"`, `"string"`, and `"object"`. Object flags require an idempotent Zod `schema` whose output is a plain JSON object. Set `defaultValue` to the safe offline/fallback value.

```ts
myFeature: {
  type: "boolean",
  defaultValue: false,
  description: "Enables my feature.",
},
```

## 2. Configure rollout or toggle state (GitOps)

Edit `flagshipFlagStates` in [`packages/pwa/src/lib/featureFlags/flagshipStates.ts`](../../../packages/pwa/src/lib/featureFlags/flagshipStates.ts).

- Omitting a flag creates it enabled with no rules, serving its registry `defaultValue`.
- Flip a boolean flag on for everyone: `myFeature: { default_variation: "on" }`.
- Kill switch (skips rules, serves `default_variation`): `myFeature: { enabled: false }`.
- Targeting rules match Worker-built context attributes (`targetingKey` as `user:<id>` / `anon:<key>`, `authenticated`, `platform`, `appVersion`, `locale`, `country`).
- **PR previews** (`--create-only`) create brand-new flags (including their initial PR rules) as drafts when absent from both `main` and Flagship, while deferring subsequent edits to any existing flag of the same type until merge. **Merging to `main`** applies full state via `flagship-sync.yml` without deploying the PWA or Worker.

### Shipping a flag ahead of a feature PR

When an in-progress feature branch needs live flag configuration on `main` (or updates to an existing flag of the same type that `--create-only` previews defer) before the feature PR is ready:

1. Delegate a subagent in an isolated worktree branched from `origin/main` to declare the flag (`clientFlags.ts` / `serverFlags.ts`) and configure its rules (`flagshipStates.ts`).
2. Validate, open a standalone flag-only PR against `main`, and — as an explicit exception to the general merge-approval rule in [`docs/agents/git-workflow.md`](../../../docs/agents/git-workflow.md) — once CI and AI review pass with all feedback addressed, queue it automatically via `@mergifyio queue` (through the `land` skill) so `flagship-sync.yml` publishes the live state.
3. Sync the feature branch with `main` once the flag PR lands.

## 3. Consume the flag

- **React (PWA):** call `useFeatureFlag("myFeature")` (or `useFeatureFlagDetails("myFeature")`) from [`packages/pwa/src/hooks/useFeatureFlag.ts`](../../../packages/pwa/src/hooks/useFeatureFlag.ts). Object values are deeply frozen; copy before mutating.
- **Cloudflare Worker:** create an evaluator with `createFeatureFlagEvaluator(c.env.FLAGS)` from [`packages/pwa/api/featureFlags.ts`](../../../packages/pwa/api/featureFlags.ts) and call `evaluate("myFeature", serverFeatureFlags.myFeature, context)` (or `evaluateAll`).

## 4. Validate

Run focused flag tests and workspace checks from the repo root:

```bash
vp run --filter @trizum/pwa test -- src/lib/featureFlags scripts/flagshipSync.test.ts
vp run check
```

For local sync commands (`flags:sync:dry-run`, `--prune`), CI behavior, and Cloudflare token setup, see [`packages/pwa/docs/cloudflare.md`](../../../packages/pwa/docs/cloudflare.md#feature-flags-flagship).
