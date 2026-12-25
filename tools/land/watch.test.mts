/// <reference types="node" />

import assert from "node:assert/strict";
import { test } from "node:test";
import { watch } from "./watch.mts";

const pr = {
  number: 42,
  state: "OPEN",
  url: "https://github.com/HorusGoul/trizum/pull/42",
  headRefOid: "abcdef0",
  mergeable: "MERGEABLE",
  mergeStateStatus: "CLEAN",
};

const early = "2026-12-14T20:00:00Z";
const late = "2026-12-14T20:01:00Z";
const human = { login: "HorusGoul", type: "User" };
const bot = { login: "github-actions[bot]", type: "Bot" };
const green = { name: "E2E", status: "completed", conclusion: "success", completed_at: late };
const failed = { ...green, conclusion: "failure", completed_at: early };
const pending = { name: "E2E", status: "in_progress" };
const queue = { ...failed, name: "Mergify Merge Queue", app: { slug: "mergify" } };
const feedback = { id: 1, user: human, body: "Please fix", created_at: early };
const reply = { ...feedback, id: 2, body: "[codex] Addressed", created_at: late };
const inline = { ...feedback, pull_request_review_id: 3 };
const review = { user: human, state: "CHANGES_REQUESTED", submitted_at: early };
const codex = { ...feedback, user: bot, body: "## Codex Review — correctness" };

const visualReport = {
  ...feedback,
  user: bot,
  body: "<!-- trizum-visual-regression -->\n### Visual regression report\n\nCommit: `dd39aad7ccc7a7a816b66d7c138c6426a563086e` · [Run (attempt 1)](https://github.com/HorusGoul/trizum/actions/runs/49397840299/attempts/1) · [Full report (download)](https://github.com/HorusGoul/trizum/actions/runs/49397840299/artifacts/16811088340)\n\n**All 80 visual comparisons passed.** Previous failure images have been cleared.",
};

const visualFailure = {
  ...failed,
  name: "Visual parity with main",
  app: { slug: "github-actions" },
};

const failedReport = {
  ...visualReport,
  body: "<!-- trizum-visual-regression -->\n### Visual regression report\n\nCommit: `abcdef0` · [Run (attempt 1)](https://github.com/HorusGoul/trizum/actions/runs/1/attempts/1)\n\n**1 failed comparison(s)** · 79/80 passed.\n\nBaseline: `main`\n\nReview the images when deciding whether to approve or reject this PR.",
};

const cases = [
  {
    name: "current successful rerun supersedes failure and ignores Mergify queue status",
    checks: [green, failed, queue],
    code: 0,
  },
  {
    name: "failed prerequisite even when another check is pending",
    checks: [failed, { ...pending, name: "Build" }],
    code: 3,
  },
  {
    name: "same queue name from another app still blocks",
    checks: [green, { ...queue, app: { slug: "other" } }],
    code: 3,
  },
  {
    name: "informational visual failure does not block",
    checks: [green, visualFailure],
    code: 0,
  },
  {
    name: "the report of an informational visual failure does not block either",
    checks: [green, visualFailure],
    issues: [failedReport],
    code: 0,
  },
  {
    name: "a visual check that timed out compared nothing and still blocks",
    checks: [green, { ...visualFailure, conclusion: "timed_out" }],
    code: 3,
  },
  {
    name: "a visual check required on main still blocks",
    checks: [green, visualFailure],
    issues: [failedReport],
    required: ["Visual parity with main"],
    code: 3,
  },
  {
    name: "a visual report for another head needs attention",
    checks: [green, visualFailure],
    issues: [{ ...failedReport, body: failedReport.body.replace("abcdef0", "1234567") }],
    code: 2,
  },
  {
    name: "a visual report that was not published needs attention",
    checks: [green, visualFailure],
    issues: [
      {
        ...failedReport,
        body: failedReport.body.replace(
          /\*\*1 failed[^]*/,
          "**Visual report publication failed.**",
        ),
      },
    ],
    code: 2,
  },
  {
    name: "a human comment next to a failed visual report",
    checks: [green, visualFailure],
    issues: [failedReport, feedback],
    code: 2,
  },
  {
    name: "a failed prerequisite next to a failed visual report",
    checks: [failed, visualFailure],
    issues: [failedReport],
    code: 3,
  },
  {
    name: "same visual check name from another app still blocks",
    checks: [green, { ...failed, name: "Visual parity with main", app: { slug: "other" } }],
    code: 3,
  },
  {
    name: "new head while waiting",
    checks: [pending],
    updated: { headRefOid: "123abcd" },
    code: 4,
  },
  { name: "initial conflict", pr: { ...pr, mergeable: "CONFLICTING" }, code: 5 },
  {
    name: "dirty merge state while waiting",
    checks: [pending],
    updated: { mergeStateStatus: "DIRTY" },
    code: 5,
  },
  { name: "unanswered human comment", issues: [feedback], code: 2 },
  {
    name: "reviewer's queue command",
    issues: [{ ...feedback, body: "@mergifyio queue" }],
    code: 0,
  },
  {
    name: "feedback mentioning the queue command",
    issues: [{ ...feedback, body: "@mergifyio queue\nPlease fix" }],
    code: 2,
  },
  ...[
    "<!-- trizum-pwa-preview -->\nPWA preview (pr-749): https://pr-749-trizum.horusdev.workers.dev",
    "<!-- trizum-ios-testflight -->\nThis PR is available on TestFlight.",
    "<!-- trizum-android-internal-testing-artifacts -->\nAndroid internal testing build is ready.",
  ].map((body) => ({
    name: `GitHub Actions deployment notice ${body.split("\n")[0]}`,
    issues: [{ ...feedback, user: bot, body }],
    code: 0,
  })),
  { name: "unrecognized Actions feedback", issues: [{ ...feedback, user: bot }], code: 2 },
  { name: "passing visual report with green checks", issues: [visualReport], code: 0 },
  {
    name: "passing visual report leaves failed prerequisites visible",
    issues: [visualReport],
    checks: [failed],
    code: 3,
  },
  {
    name: "visual report marker alone does not dismiss a publication failure",
    issues: [
      {
        ...visualReport,
        body: visualReport.body.replace(
          "All 80 visual comparisons passed.",
          "Visual report publication failed.",
        ),
      },
    ],
    code: 2,
  },
  {
    name: "passing visual report alongside a Codex review",
    issues: [visualReport, codex],
    code: 2,
  },
  {
    name: "a reviewer quoting a passing visual report",
    issues: [{ ...visualReport, user: human }],
    code: 2,
  },
  {
    name: "edited feedback after acknowledgement",
    issues: [
      { ...feedback, updated_at: late },
      { ...reply, created_at: early },
    ],
    code: 2,
  },
  {
    name: "inline feedback needs a newer reply in its own thread",
    inline: [inline, { ...reply, in_reply_to_id: 9 }],
    issues: [reply],
    code: 2,
  },
  { name: "Codex review heading blocks until acknowledged", issues: [codex], code: 2 },
  { name: "bot inline finding", inline: [{ ...inline, user: bot }], code: 2 },
  { name: "changes requested without a comment", reviews: [review], code: 2 },
  {
    name: "acknowledged issues, thread replies and superseded reviews",
    issues: [feedback, codex, reply],
    inline: [inline, { ...reply, in_reply_to_id: 1 }],
    reviews: [{ ...review, state: "APPROVED", submitted_at: late }, review],
    code: 0,
  },
  {
    name: "review request supersedes earlier bot feedback",
    issues: [
      { ...feedback, user: bot },
      { ...feedback, body: "@codex review", created_at: late },
    ],
    reviews: [{ ...review, user: bot }],
    code: 0,
  },
];

type Scenario = {
  pr?: typeof pr;
  updated?: Partial<typeof pr>;
  checks?: (typeof pending)[];
  issues?: (typeof feedback)[];
  inline?: (typeof feedback)[];
  reviews?: (typeof review)[];
  required?: string[];
};

function github(fixture: Scenario = {}) {
  let views = 0;

  return (args: string[]) => {
    if (args[0] === "pr") {
      assert.deepEqual(args.slice(1, 3), ["view", "--json"]);
      const head = views++ ? fixture.updated : undefined;

      return Promise.resolve(JSON.stringify({ ...pr, ...fixture.pr, ...head }));
    }

    assert.deepEqual(args.slice(0, 5), ["api", "--method", "GET", "--paginate", "--slurp"]);
    const runs = fixture.checks ?? [green];

    const endpoints = new Map<string, string>([
      [
        "commits/abcdef0/check-runs",
        JSON.stringify(
          runs.length
            ? runs.map((run) => ({ total_count: runs.length, check_runs: [run] }))
            : [{ total_count: 0, check_runs: [] }],
        ),
      ],
      ["issues/42/comments", JSON.stringify([[], fixture.issues ?? []])],
      ["pulls/42/comments", JSON.stringify([[], fixture.inline ?? []])],
      [
        "rules/branches/main",
        JSON.stringify([
          [
            {
              type: "required_status_checks",
              parameters: {
                required_status_checks: (fixture.required ?? ["E2E"]).map((context) => ({
                  context,
                })),
              },
            },
          ],
        ]),
      ],
      ["pulls/42/reviews", JSON.stringify([[], fixture.reviews ?? []])],
    ]);

    const result = endpoints.get(
      args[5].replace("repos/{owner}/{repo}/", "").replace("?per_page=100", ""),
    );

    assert.ok(result, args[5]);

    return Promise.resolve(result);
  };
}

function noWait(): Promise<void> {
  assert.fail("Unexpected polling");
}

for (const fixture of cases) {
  void test(fixture.name, async () => {
    const result = await watch(github(fixture), noWait, "");
    assert.equal(result.code, fixture.code);
  });
}

void test("a push during green checks prevents a stale success", async () => {
  const result = await watch(github({ updated: { headRefOid: "123abcd" } }), noWait);
  assert.equal(result.code, 4);
});

void test("a push during the rules lookup prevents a stale success", async () => {
  const checks = [green, visualFailure];
  const before = github({ checks });
  const after = github({ checks, pr: { ...pr, headRefOid: "123abcd" } });
  let pushed = false;

  const result = await watch((args) => {
    if (args.at(-1)?.includes("rules/branches/main")) pushed = true;

    return (pushed ? after : before)(args);
  }, noWait);

  assert.ok(pushed);
  assert.equal(result.code, 4);
});

void test("closing the PR or losing review pages cannot yield a clean snapshot", async () => {
  await assert.rejects(
    watch(github({ updated: { state: "CLOSED" } }), noWait),
    /open pull request/,
  );
  const read = github();
  await assert.rejects(
    watch(
      (args) => (args.at(-1)?.includes("/reviews") ? Promise.resolve("[]") : read(args)),
      noWait,
    ),
    /Incomplete review data/,
  );
});

void test("missing prerequisite checks time out even with a Mergify queue result", async () => {
  let elapsed = 0;

  const result = await watch(github({ checks: [queue] }), (ms) => {
    elapsed += ms;
    assert.ok(elapsed <= 120_000);

    return Promise.resolve();
  });

  assert.equal(elapsed, 120_000);
  assert.equal(result.code, 3);
});

void test("waits for mergeability and pending checks, then reads updated feedback", async () => {
  const waiting = github({ pr: { ...pr, mergeable: "UNKNOWN" } });
  const checking = github({ checks: [pending] });
  const answered = github({ issues: [{ ...feedback, user: { login: "reviewer", type: "User" } }] });
  const reads = [waiting, checking, answered];
  let polls = 0;

  const result = await watch(
    (args) => reads[polls](args),
    (ms) => {
      assert.equal(ms, 10_000);
      polls++;

      return Promise.resolve();
    },
    " , reviewer , other",
  );

  assert.equal(result.code, 2);
  assert.equal(polls, 2);
});

void test("rate limits back off at most four times and unrelated errors propagate", async () => {
  const delays: number[] = [];

  const wait = (ms: number) => {
    delays.push(ms);

    return Promise.resolve();
  };

  await assert.rejects(
    watch(() => Promise.reject(new Error("HTTP 429")), wait),
    /429/,
  );
  assert.equal(delays.length, 4);

  for (const [index, delay] of delays.entries()) {
    assert.ok(delay >= 2000 * 2 ** index && delay <= 4000 * 2 ** index);
  }

  await assert.rejects(
    watch(() => Promise.reject(new Error("HTTP 403")), noWait),
    /403/,
  );
});

void test("incomplete check pages cannot pass", async () => {
  const read = github();
  await assert.rejects(
    watch(
      (args) =>
        args.at(-1)?.includes("/check-runs")
          ? Promise.resolve(JSON.stringify([{ total_count: 2, check_runs: [green] }]))
          : read(args),
      noWait,
    ),
    /Incomplete check runs/,
  );
});
