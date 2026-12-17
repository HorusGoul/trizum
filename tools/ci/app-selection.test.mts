/// <reference types="node" />

import assert from "node:assert/strict";
import { test } from "node:test";
import { appSelection } from "./app-selection.mts";

const none = { e2e: false, server: false, storybook: false, preview: false };
const pwa = { ...none, e2e: true, preview: true };
const all = { e2e: true, server: true, storybook: true, preview: true };

void test("skip known documentation, isolated tools and native-only changes", () => {
  assert.deepEqual(appSelection([]), none);
  assert.deepEqual(
    appSelection([
      "README.md",
      ".changeset/bug-fix.md",
      ".agents/skills/land/SKILL.md",
      "docs/agents/coding.md",
      "refactors/past/plan.md",
      "packages/pwa/docs/cloudflare.md",
      "packages/pwa/e2e/README.md",
      "packages/pwa/locale/docs/terminology.md",
      ".github/ISSUE_TEMPLATE/bug_report.yml",
      "packages/server/README.md",
      "tools/land/queue.mts",
      "tools/oxlint/design/index.ts",
      "tools/merge-preflight.test.mts",
      "packages/mobile/android/app/build.gradle",
      "packages/mobile/ios/App/Podfile",
      "packages/receipt-benchmark/src/main.ts",
      "packages/screenshots/src/generate-previews.ts",
      "packages/ts-template/src/index.ts",
    ]),
    none,
  );
});

void test("use the full suite for E2E changes, including screenshot seed inputs", () => {
  for (const path of [
    "packages/pwa/e2e/smoke.spec.ts",
    "packages/pwa/e2e/harness/trizum.fixture.ts",
    "packages/pwa/playwright.config.ts",
    "packages/screenshots/src/seedParty.ts",
    "packages/screenshots/src/screenshots/all-screenshots.ts",
    "packages/screenshots/src/data/migration-data.ts",
  ]) {
    assert.deepEqual(appSelection([path]), { ...none, e2e: true }, path);
  }
});

void test("select the PWA for web, Worker, flag export and build dependencies", () => {
  for (const path of [
    "packages/pwa/src/main.tsx",
    "packages/pwa/api/routes/feature-flags.ts",
    "packages/pwa/scripts/sync-flagship-flags.ts",
    "packages/pwa/public/maskable.svg",
    "packages/mobile/admob.config.json",
    "packages/mcp/src/widget.tsx",
    "packages/router-dev/src/index.ts",
    "packages/router-core/src/index.ts",
    "packages/stack-motion/src/index.ts",
    "packages/analytics/src/index.ts",
  ]) {
    assert.deepEqual(appSelection([path]), pwa, path);
  }
});

void test("select Storybook alone for its configuration and include the PWA for UI inputs", () => {
  assert.deepEqual(appSelection(["packages/ui/.storybook/main.ts"]), { ...none, storybook: true });

  for (const name of [
    "ui",
    "icon-sprite",
    "tw-dynamic-themes",
    "tailwindcss-safe-area-capacitor",
  ]) {
    assert.deepEqual(
      appSelection([`packages/${name}/src/index.ts`]),
      { ...pwa, storybook: true },
      name,
    );
  }
});

void test("select the container for server changes and combine consumers across files", () => {
  assert.deepEqual(appSelection(["packages/server/Dockerfile"]), { ...none, server: true });
  assert.deepEqual(appSelection(["packages/logging/src/index.ts"]), { ...pwa, server: true });
  assert.deepEqual(appSelection(["packages/server/src/app.ts", "packages/ui/src/Button.tsx"]), all);
  assert.deepEqual(appSelection(["packages/pwa/src/app.ts", "docs/app.ts"]), pwa);
});

void test("run everything for uncertain diffs, infrastructure, manifests and unknown inputs", () => {
  assert.deepEqual(appSelection(null), all);

  for (const path of [
    ".github/workflows/ci.yml",
    ".github/workflows/pwa-preview.yml",
    "tools/ci/app-selection.mts",
    "tools/ci/changed-files.mts",
    "pnpm-lock.yaml",
    "patches/fix.patch",
    "packages/tsconfig/base.json",
    "packages/mobile/package.json",
    "packages/receipt-benchmark/package.json",
    "packages/future/src/index.ts",
    "tools/new-tool.mts",
    "new.config.ts",
  ]) {
    assert.deepEqual(appSelection(["README.md", path]), all, path);
  }
});

void test("mapped package documentation alone never enables browser shards", () => {
  const docs = [
    "packages/router/README.md",
    "packages/mcp/CHANGELOG.md",
    "packages/router-core/docs/intro.md",
  ];

  assert.deepEqual(appSelection(docs), none);
  assert.deepEqual(appSelection([...docs, "packages/mcp/src/index.ts"]), pwa);
});
