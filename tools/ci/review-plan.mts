/// <reference types="node" />

import { execFileSync, spawnSync } from "node:child_process";
import { parseArgs } from "node:util";

interface Risk {
  area: string;
  matches: RegExp;
  compare: string;
  suites: string[];
  task?:
    | "test:land"
    | "test:merge-preflight"
    | "test:ci"
    | "@trizum/mobile#test"
    | "@trizum/validation-coordinator#test"
    | "test:lint-plugins";
}

// Only checked-in filters may reach the test runners. A filename in a diff is
// untrusted, and a single behavior can cross multiple package boundaries.
const risks: Risk[] = [
  {
    area: "Expense edits and history",
    matches:
      /^packages\/(mcp\/|pwa\/(api\/mcp\/|src\/(hooks\/useParty\.|models\/(expense|timeline|migration)|lib\/(expense|duplicateExpense|debtTransfer)|.*(Expense|Timeline|\.expense|\.timeline|\.add\.))))/,
    compare:
      "Edit a multi-payer expense through PWA and MCP. Preserve the split on rename, then delete, restore and reopen.",
    suites: [
      "src/hooks/useParty.test.ts",
      "src/models/expense.test.ts",
      "api/mcp/expenseService.network.test.ts",
      "e2e/expense-timeline.spec.ts",
    ],
  },
  {
    area: "Membership and persistence",
    matches:
      /^packages\/pwa\/src\/(models\/party|hooks\/useParty|lib\/(createParty|joinParty|automerge|testing\/(persistence|memoryStorage|createDeferred))|routes\/(new\/|join\.|party.*\.(who|settings)))/,
    compare:
      "Retry a failed join while another participant edits. Reopen offline and check membership, identity and legacy fields.",
    suites: [
      "src/lib/testing/persistence.test.ts",
      "src/hooks/useParty.test.ts",
      "src/lib/createParty.test.ts",
      "src/lib/joinParty.test.ts",
      "src/hooks/usePartyList.test.tsx",
      "e2e/settings.spec.ts",
    ],
  },
  {
    area: "IndexedDB persistence",
    matches:
      /^packages\/(storage\/|pwa\/(src\/lib\/storage\.|e2e\/(party-details-persistence|repayment-edit)\.spec\.ts$))/,
    compare:
      "Hold a save acknowledgment and a party read. Check that the form stays locked and that a missing expense redirects only after loading.",
    suites: ["e2e/party-details-persistence.spec.ts", "e2e/repayment-edit.spec.ts"],
  },
  {
    area: "Balance synchronization",
    matches:
      /^packages\/pwa\/src\/(lib\/(appWorker\/|automerge|expenseChunk|expenses\.|recalculatePartyBalances\.)|hooks\/useParty\.|models\/(party|expense))/,
    compare:
      "Delay an expense chunk and interrupt overlapping requests. Every caller must settle and incomplete data must preserve balances.",
    suites: [
      "src/lib/recalculatePartyBalances.test.ts",
      "src/lib/appWorker/balanceSync.test.ts",
      "src/lib/appWorker/client.test.ts",
      "api/mcp/expenseService.network.test.ts",
      "e2e/expense-log.spec.ts",
    ],
  },
  {
    area: "Receipt totals",
    matches: /^packages\/(receipt-benchmark\/|pwa\/(api|src)\/.*receipt)/i,
    compare:
      "Compare address text with conflicting prices, symbol and code variants in both suggestions and full extraction.",
    suites: [
      "api/premium/receiptSuggestions.test.ts",
      "api/premium/receiptVerification.test.ts",
      "api/routes/receipts.test.ts",
    ],
  },
  {
    area: "Flags and targeting",
    matches: /^(packages\/pwa\/.*(feature-?flag|flagship)|\.github\/workflows\/(pwa-|flagship))/i,
    compare:
      "Switch accounts with a request in flight. Compare disabled, absent and invalid values. Check preview promotion, stale reruns and token scope.",
    suites: [
      "src/lib/featureFlags/trizumFeatureFlagsProvider.test.ts",
      "api/routes/feature-flags.test.ts",
      "scripts/flagshipSync.test.ts",
    ],
  },
  {
    area: "Navigation and interaction",
    matches:
      /^packages\/(router[^/]*\/|stack-motion\/|ui\/src\/|screenshots\/src\/(main\.|screenshots\/|seedParty\.|data\/)|pwa\/(src\/(components\/|routes\/|.*\.(tsx|css)$)|e2e\/.*\.ts$))/,
    compare:
      "Check narrow and desktop layouts. Use keyboard, tap, hold then tap, interrupt navigation and reopen after Back. Inspect focus, clipping and motion on the active screen.",
    suites: [
      "e2e/harness.spec.ts",
      "e2e/sheet-navigation.spec.ts",
      "e2e/payment-methods.spec.ts",
      "e2e/active-screen.spec.ts",
      "e2e/home-party-management.spec.ts",
      "e2e/visual-qa-guardrails.spec.ts",
      "scripts/visualQaGuardrails.test.ts",
    ],
  },
  {
    area: "Local preview and browser startup",
    matches:
      /^packages\/pwa\/(package\.json$|vite\.config|wrangler\.|playwright\.|api\/(auth|cors|routes\/spycat)|scripts\/localServer)/,
    compare:
      "Start a clean preview without Cloudflare credentials. Check a second checkout and an occupied Portless route. Confirm an explicit remote target is honored.",
    suites: [
      "e2e/smoke.spec.ts",
      "scripts/playwrightTimings.test.ts",
      "scripts/localServer.test.ts",
      "api/auth-origins.test.ts",
      "api/auth-session.test.ts",
      "api/routes/spycat.test.ts",
    ],
  },
  {
    area: "Validation scheduling",
    matches:
      /^(packages\/validation-coordinator\/|packages\/pwa\/vite\.config\.ts$|package\.json$|vite\.config\.ts$)/,
    compare:
      "Queue two tasks in one checkout and interrupt the first. Verify the child stops before the next task starts.",
    suites: [],
    task: "@trizum/validation-coordinator#test",
  },
  {
    area: "Test lint rules",
    matches: /^tools\/oxlint\//,
    compare: "Check both invalid examples and intentional exceptions in the rule fixtures.",
    suites: [],
    task: "test:lint-plugins",
  },
  {
    area: "Translation conflicts",
    matches: /^packages\/(pwa|ui)\/(.*\.po$|lingui\.|scripts\/lingui)/,
    compare:
      "Extract twice. Preserve independent translations and reject conflicting entries without overwriting the catalog.",
    suites: ["scripts/lingui.test.ts"],
  },
  {
    area: "Android dependency recovery",
    matches:
      /^(packages\/mobile\/(android\/|src\/run-android-gradle|check-android)|\.github\/workflows\/(android-|mobile-build))/,
    compare:
      "Check Maven throttling, mixed failures and a second failure. Only an isolated classpath rate limit should retry once.",
    suites: [],
    task: "@trizum/mobile#test",
  },
  {
    area: "Branch conflicts",
    matches: /^(tools\/merge-preflight|vite\.config\.ts$|pnpm-lock\.yaml$|packages\/.*\.po$)/,
    compare:
      "Check the actual committed stack against the latest base with `vp run merge-preflight`. Fixture tests alone cannot establish mergeability.",
    suites: [],
    task: "test:merge-preflight",
  },
  {
    area: "Landing decisions",
    matches: /^(tools\/land\/|\.mergify\.)/,
    compare:
      "Replay stale heads, new feedback, unchanged advisories, cancelled queues and incomplete checks before trusting the next step.",
    suites: [],
    task: "test:land",
  },
  {
    area: "CI selection",
    matches: /^(tools\/ci\/|\.github\/workflows\/)/,
    compare:
      "Check moves across package boundaries and unavailable diffs. Uncertain changes must select all affected jobs.",
    suites: [],
    task: "test:ci",
  },
];

export const packageDocumentation =
  /^packages\/[^/]+\/((README|CHANGELOG|AGENTS)\.md|docs\/.*\.md)$/;

export function reviewPlan(files: string[] | null) {
  const inputs = files?.filter((path) => !packageDocumentation.test(path));

  const selected = risks.filter(
    (risk) => !inputs || inputs.some((path) => risk.matches.test(path)),
  );

  const suites = [...new Set(selected.flatMap((risk) => risk.suites))];
  const unit = suites.filter((path) => !path.startsWith("e2e/"));
  const browser = suites.filter((path) => path.startsWith("e2e/"));

  const tasks = [...new Set(selected.flatMap((risk) => risk.task ?? []))];

  return { selected, unit, browser, tasks };
}

export function reviewSummary(files: string[] | null, base?: string) {
  const { selected, unit, browser, tasks } = reviewPlan(files);

  // Only print a Git-resolved commit. Branch names can contain shell syntax.
  const command =
    base && /^[a-f0-9]{40}$/.test(base)
      ? `Run locally with \`vp run review:plan --base ${base} --run\`. Record results and gaps separately.`
      : "";

  return (
    [
      "### Suggested regression checks",
      files === null ? "Diff unavailable. Showing all mapped areas." : "",
      ...selected.map((risk) => `- **${risk.area}** — ${risk.compare}`),
      selected.length ? command : "No mapped areas. Check affected callers manually.",
      ...[...unit, ...browser].map((suite) => `- \`${suite}\``),
      ...tasks.map((task) => `- \`vp run ${task}\``),
      "This plan does not establish coverage or replace workspace checks.",
    ]
      .filter(Boolean)
      .join("\n") + "\n"
  );
}

export function localDiff(base: string, cwd: string) {
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });

  const sha = git("rev-parse", "--verify", "--end-of-options", base + "^{commit}").trim();
  const bases = git("merge-base", "--all", sha, "HEAD").trim().split("\n");

  if (bases.length !== 1) throw new Error("Ambiguous merge base. Specify a unique --base.");

  const tracked = git("diff", "--no-renames", "--name-only", "-z", bases[0], "--");
  const added = git("ls-files", "--others", "--exclude-standard", "-z");

  return { base: bases[0], files: (tracked + added).split("\0").filter(Boolean) };
}

function run(...args: string[]) {
  const result = spawnSync("vp", ["run", ...args], {
    stdio: "inherit",
  });

  if (result.error) throw result.error;

  if (result.status !== 0) process.exit(result.status ?? 1);
}

// Full workspace validation already ran unit and tooling suites. Release its
// coordinator slot before test:e2e acquires the shared browser slot.
export function afterWorkspace(files: string[] | null) {
  const { browser } = reviewPlan(files);

  return browser.length ? ["--filter", "@trizum/pwa", "test:e2e", ...browser] : [];
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      base: { type: "string", default: "origin/main" },
      run: { type: "boolean" },
      "after-workspace": { type: "boolean" },
    },
  });

  if (values["after-workspace"]) {
    const ci = process.env.CI;

    if (ci && ci !== "0" && ci !== "false") process.exit(0);

    let files: string[] | null = null;

    try {
      files = localDiff(process.env.TRIZUM_REVIEW_BASE ?? values.base, process.cwd()).files;
    } catch {
      process.stderr.write("Diff unavailable. Running all mapped browser suites.\n");
    }

    const args = afterWorkspace(files);

    if (args.length) {
      // A stale prebuilt bundle or an external server cannot validate local edits.
      delete process.env.PLAYWRIGHT_BASE_URL;
      delete process.env.PLAYWRIGHT_SKIP_BUILD;
      process.env.PORTLESS_UNPRIVILEGED ??= "1";
      run(...args);
    }

    process.exit(0);
  }

  const { files, base } = localDiff(values.base, process.cwd());

  process.stdout.write(reviewSummary(files, base));

  if (values.run) {
    const { selected, unit, browser, tasks } = reviewPlan(files);

    if (!selected.length) throw new Error("No mapped suites to run.");

    for (const task of tasks) run(task);

    if (unit.length) run("--filter", "@trizum/pwa", "test", ...unit);

    if (browser.length) run("--filter", "@trizum/pwa", "test:e2e", ...browser);
  }
}
