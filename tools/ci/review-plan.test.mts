/// <reference types="node" />

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { afterWorkspace, localDiff, reviewPlan, reviewSummary } from "./review-plan.mts";

void test("review shared writes across clients and include each affected suite once", () => {
  const files = ["packages/pwa/src/hooks/useParty.ts", "packages/pwa/api/mcp/expenseService.ts"];
  const { unit, browser } = reviewPlan(files);

  assert.ok(unit.includes("api/mcp/expenseService.network.test.ts"));
  assert.ok(unit.includes("src/hooks/useParty.test.ts"));
  assert.ok(unit.includes("src/lib/joinParty.test.ts"));
  assert.ok(browser.includes("e2e/expense-log.spec.ts"));
  assert.equal(unit.length, new Set(unit).size);
  assert.deepEqual(reviewSummary(files), reviewSummary([...files].reverse()));
});

void test("the shared calculator exercises its own tests and both balance callers", () => {
  const { unit } = reviewPlan(["packages/pwa/src/lib/recalculatePartyBalances.ts"]);
  assert.ok(unit.includes("src/lib/recalculatePartyBalances.test.ts"));
  assert.ok(unit.includes("src/lib/appWorker/balanceSync.test.ts"));
  assert.ok(unit.includes("api/mcp/expenseService.network.test.ts"));
});

void test("map counterpart and failure paths without treating untrusted filenames as commands", () => {
  for (const [file, suite] of [
    ["packages/pwa/api/premium/receiptSuggestions.ts", "api/routes/receipts.test.ts"],
    ["packages/pwa/src/lib/featureFlags/registry.ts", "scripts/flagshipSync.test.ts"],
    ["packages/pwa/src/lib/appWorker/proxy.ts", "src/lib/appWorker/client.test.ts"],
    ["packages/storage/src/indexedDB.ts", "e2e/party-details-persistence.spec.ts"],
    ["packages/storage/src/indexedDB.ts", "e2e/repayment-edit.spec.ts"],
    ["packages/pwa/src/lib/storage.ts", "e2e/repayment-edit.spec.ts"],
    ["packages/ui/src/Menu.tsx", "e2e/sheet-navigation.spec.ts"],
    ["packages/pwa/e2e/pages/home.page.ts", "e2e/active-screen.spec.ts"],
    ["packages/pwa/scripts/localServer.ts", "scripts/localServer.test.ts"],
    ["packages/pwa/package.json", "e2e/smoke.spec.ts"],
    ["packages/pwa/e2e/review/capture.spec.ts", "e2e/visual-qa-guardrails.spec.ts"],
  ]) {
    const { unit, browser } = reviewPlan([file]);
    assert.ok([...unit, ...browser].includes(suite), file);
  }

  assert.deepEqual(reviewPlan(["packages/validation-coordinator/src/cli.ts"]).tasks, [
    "@trizum/validation-coordinator#test",
  ]);
  const path = "packages/pwa/src/routes/--config=untrusted\n# misleading.tsx";

  assert.equal(reviewSummary([path]).includes("untrusted"), false);
  assert.equal(reviewPlan(["docs/readme.md"]).selected.length, 0);
});

void test("unknown CI diffs show every area and every mapped test exists", () => {
  const { selected, unit, browser } = reviewPlan(null);

  assert.ok(selected.length > 0);
  assert.match(reviewSummary(null), /Diff unavailable/);
  assert.doesNotMatch(reviewSummary(null), /--run/);

  for (const file of [...unit, ...browser]) {
    assert.ok(existsSync(new URL("../../packages/pwa/" + file, import.meta.url)), file);
  }
});

void test("a local plan includes committed, staged, unstaged, removed and untracked paths", (context) => {
  const cwd = mkdtempSync(join(tmpdir(), "review-plan-"));
  context.after(() => rmSync(cwd, { force: true, recursive: true }));

  const git = (...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" });
  const put = (name: string) => writeFileSync(join(cwd, name), "baseline");

  const commit = () =>
    git("-c", "user.name=Fixture", "-c", "user.email=test@example.test", "commit", "-m", "fixture");

  git("init", "--quiet");
  put("old");
  put("modified");
  git("add", ".");
  commit();
  git("tag", "base");
  put("committed");
  git("add", ".");
  commit();
  renameSync(join(cwd, "old"), join(cwd, "renamed"));
  git("add", ".");
  writeFileSync(join(cwd, "modified"), "edit");
  put("new\nfile");

  assert.deepEqual(localDiff("base", cwd).files.sort(), [
    "committed",
    "modified",
    "new\nfile",
    "old",
    "renamed",
  ]);
});

void test("include existing recovery and conflict fixtures without running a live retry or merge", () => {
  const { tasks, unit, browser } = reviewPlan([
    "packages/mobile/android/build.gradle",
    "packages/pwa/src/locales/es/messages.po",
    "packages/pwa/playwright.config.ts",
    "tools/land/status.mts",
    ".github/workflows/ci.yml",
  ]);

  assert.deepEqual(tasks, ["@trizum/mobile#test", "test:merge-preflight", "test:land", "test:ci"]);
  assert.ok(unit.includes("scripts/lingui.test.ts"));
  assert.deepEqual(browser, ["e2e/smoke.spec.ts"]);
});

void test("after the workspace tests only run uncovered browser suites, once and locally", () => {
  const files = [
    "packages/pwa/src/lib/testing/persistence.ts",
    "packages/pwa/src/lib/joinParty.ts",
  ];

  const { unit, browser } = reviewPlan(files);
  assert.ok(unit.includes("src/lib/joinParty.test.ts"));
  assert.deepEqual(browser, ["e2e/settings.spec.ts"]);
  assert.deepEqual(afterWorkspace(files), ["--filter", "@trizum/pwa", "test:e2e", ...browser]);
  assert.deepEqual(afterWorkspace(["tools/land/status.mts"]), []);
  assert.deepEqual(afterWorkspace(["README.md"]), []);
  assert.deepEqual(afterWorkspace(null).slice(3), reviewPlan(null).browser);
});

void test("the automatic runner skips CI, ignores foreign previews and propagates browser failures", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "review-run-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const cli = fileURLToPath(new URL("./review-plan.mts", import.meta.url));
  writeFileSync(
    join(cwd, "vp"),
    [
      "#!/bin/sh",
      'echo "$@"',
      'test -z "$PLAYWRIGHT_BASE_URL$PLAYWRIGHT_SKIP_BUILD" || exit 3',
      'test "$PORTLESS_UNPRIVILEGED" = 1 || exit 4',
      "exit 7",
    ].join("\n"),
    { mode: 0o755 },
  );

  function run(ci: string) {
    return spawnSync(process.execPath, [cli, "--after-workspace"], {
      cwd,
      env: {
        CI: ci,
        PATH: cwd,
        PLAYWRIGHT_BASE_URL: "https://example.org",
        PLAYWRIGHT_SKIP_BUILD: "true",
      },
      encoding: "utf8",
    });
  }

  assert.equal(run("true").status, 0);
  const local = run("false");
  assert.equal(local.status, 7);
  assert.equal(local.stdout.trim(), ["run", ...afterWorkspace(null)].join(" "));
});

void test("package documentation does not add local suites to a mixed change", () => {
  const docs = [
    "packages/router/README.md",
    "packages/mcp/CHANGELOG.md",
    "packages/router-core/docs/intro.md",
  ];

  assert.deepEqual(afterWorkspace(docs), []);
  assert.deepEqual(afterWorkspace([...docs, "packages/mcp/src/index.ts"]), [
    "--filter",
    "@trizum/pwa",
    "test:e2e",
    "e2e/expense-timeline.spec.ts",
  ]);
});
