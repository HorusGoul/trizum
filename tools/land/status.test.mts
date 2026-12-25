/// <reference types="node" />

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Review } from "./pullfrog.mts";
import { inspectLanding } from "./status.mts";

type Input = Parameters<typeof inspectLanding>[0];

const requested = {
  url: "https://github.com/HorusGoul/trizum/pull/42",
  headSha: "abc1234",
  goal: "merge",
} satisfies Input["requested"];

const summary = {
  kind: "review",
  id: "1",
  author: "pullfrog[bot]",
  reviewState: "COMMENTED",
  body: "Consider a second postcode format.",
  createdAt: "2026-12-10T00:00:00Z",
};

const thread = { id: "2", isResolved: true, moreComments: false, comments: [summary] };
const check = { name: "E2E", status: "success", required: true };

const pr = {
  url: requested.url,
  headSha: requested.headSha,
  state: "open",
  baseBranch: "main",
  mergeability: "mergeable",
  isDraft: false,
  checks: { failed: [], pending: 0 },
  checkRuns: [check],
  unresolvedThreads: 0,
  conversation: {
    comments: [summary],
    reviewThreads: [thread],
    truncated: false,
    nextCursor: null,
  },
} satisfies Input["pr"];

const initial = inspectLanding({ requested, pr });
const reviewed = initial.reviewKey;
const input = { requested, pr, reviewed, previous: initial.queue.receipt };

void test("a reviewed advisory stays settled across CI wakes, but never authorizes a queue command", () => {
  assert.equal(initial.next, "inspect-feedback");
  assert.ok(reviewed);
  assert.equal(inspectLanding(input).next, "verify-queue-gates");
  assert.equal(inspectLanding({ pr, reviewed }).next, "verify-authorization");
  assert.equal(
    inspectLanding({ ...input, requested: { ...requested, url: requested.url + "0" } }).next,
    "verify-authorization",
  );
  const pushed = { ...pr, headSha: "def5678" };
  assert.equal(inspectLanding({ ...input, pr: pushed }).next, "revalidate-head");
  assert.equal(
    inspectLanding({ ...input, pr: pushed, requested: { ...requested, headSha: pushed.headSha } })
      .next,
    "verify-queue-gates",
  );

  for (const waiting of [
    { ...pr, checkRuns: [] },
    { ...pr, mergeability: "unknown" },
    { ...pr, checks: { pending: 1, failed: [] } },
    { ...pr, checkRuns: [{ ...check, status: "pending" }] },
  ]) {
    assert.equal(inspectLanding({ ...input, pr: waiting }).next, "await-checks");
  }
});

void test("a failing visual comparison is reported without blocking the queue", () => {
  const visual = {
    name: "Visual parity with main",
    status: "failure",
    required: false,
    url: "https://github.com/HorusGoul/trizum/actions/runs/7/job/8",
  };

  const inspect = (...extra: Input["pr"]["checkRuns"] & object) =>
    inspectLanding({
      ...input,
      pr: {
        ...pr,
        checks: { ...pr.checks, failed: extra.map(({ name }) => name) },
        checkRuns: [check, ...extra],
      },
    });

  assert.equal(inspect(visual).next, "verify-queue-gates");
  assert.deepEqual(inspect(visual).informational, [visual.name]);

  for (const blocking of [
    { ...visual, required: true },
    { ...visual, url: "https://example.com/runs/7" },
    { ...visual, name: "E2E (webkit)" },
  ]) {
    assert.equal(inspect(blocking).next, "address-blockers");
    assert.deepEqual(inspect(blocking).blockers, [`Check failed: ${blocking.name}.`]);
  }
});

void test("a changed summary, discussion, inline reply or base triggers inspection on an unchanged queue", () => {
  const comment = { ...summary, id: "3", kind: "issue-comment", body: "New reproduction" };

  for (const conversation of [
    { ...pr.conversation, comments: [{ ...summary, body: "Wrong total" }] },
    { ...pr.conversation, comments: [summary, comment] },
    { ...pr.conversation, reviewThreads: [{ ...thread, comments: [summary, comment] }] },
  ]) {
    const wake = inspectLanding({ ...input, pr: { ...pr, conversation } });
    assert.equal(wake.queue.changed, false);
    assert.equal(wake.next, "inspect-feedback");
    assert.notEqual(wake.reviewKey, reviewed);
  }

  assert.equal(
    inspectLanding({ ...input, pr: { ...pr, baseBranch: "other" } }).next,
    "inspect-feedback",
  );
});

void test("missing pages and check placeholders cannot establish a clean read", () => {
  for (const partial of [
    { ...pr, checks: { ...pr.checks, incomplete: true } },
    { ...pr, checkRuns: [{ ...check, placeholder: true }] },
    { ...pr, unresolvedThreadsTruncated: true },
    { ...pr, conversation: { ...pr.conversation, reviewThreads: null } },
    { ...pr, conversation: { ...pr.conversation, nextCursor: "next" } },
    {
      ...pr,
      conversation: { ...pr.conversation, reviewThreads: [{ ...thread, moreComments: true }] },
    },
  ]) {
    assert.equal(inspectLanding({ ...input, pr: partial }).next, "reconcile-snapshot");
  }
});

void test("required mobile skips follow the queue rules without masking failures", () => {
  for (const name of [
    "Mobile Sync (android)",
    "Mobile Sync (ios)",
    "Mobile Ruby (android)",
    "Mobile Ruby (ios)",
    "Check Android",
  ]) {
    const mobile = { ...check, name, status: "skipped" };
    const skipped = { ...pr, checkRuns: [check, mobile] };
    assert.equal(inspectLanding({ requested, pr: skipped }).next, "inspect-feedback", name);
    assert.equal(inspectLanding({ ...input, pr: skipped }).next, "verify-queue-gates", name);

    for (const status of ["failure", "cancelled", "neutral", "action-required"]) {
      const failed = { ...pr, checkRuns: [check, { ...mobile, status }] };
      assert.equal(inspectLanding({ ...input, pr: failed }).next, "address-blockers", name);
    }

    const failed = { ...skipped, checks: { ...pr.checks, failed: [name] } };
    assert.equal(inspectLanding({ ...input, pr: failed }).next, "address-blockers", name);
  }

  for (const name of ["Check (build)", "Mobile Changes", "Mobile Sync (other)"]) {
    const skipped = { ...pr, checkRuns: [check, { ...check, name, status: "skipped" }] };
    assert.equal(inspectLanding({ ...input, pr: skipped }).next, "address-blockers", name);
  }
});

void test("a neutral queue check alone cannot establish that a stacked PR is idle", () => {
  const stacked = {
    ...pr,
    baseBranch: "parent",
    checkRuns: [check, { name: "Mergify Merge Queue", status: "neutral" }],
  };

  assert.equal(inspectLanding({ ...input, pr: stacked }).next, "reconcile-snapshot");
});

void test("all blockers survive an old review decision, even on an outdated thread", () => {
  const blocked = {
    ...pr,
    isDraft: true,
    mergeability: "conflicting",
    checkRuns: [
      { ...check, status: "cancelled" },
      { ...check, name: "Build", status: "skipped" },
    ],
    checks: { ...pr.checks, failed: ["Lint"] },
    conversation: {
      ...pr.conversation,
      reviewThreads: [{ ...thread, isResolved: false, isOutdated: true }],
    },
  };

  const status = inspectLanding({ ...input, pr: blocked });
  assert.equal(status.next, "address-blockers");
  assert.equal(status.blockers.length, 6);
  assert.equal(status.reviewKey, undefined);
  assert.equal(
    inspectLanding({ ...input, pr: { ...pr, unresolvedThreads: 1 } }).next,
    "address-blockers",
  );
});

void test("only a later approval by the same reviewer supersedes requested changes", () => {
  const rejection = { ...summary, reviewState: "CHANGES_REQUESTED" };
  const later = { ...summary, id: "4", createdAt: "2026-12-10T00:01:00Z" };
  const approval = { ...later, reviewState: "APPROVED" };

  for (const other of [
    later,
    { ...approval, author: "elsewhere" },
    { ...approval, createdAt: summary.createdAt },
  ]) {
    const conversation = { ...pr.conversation, comments: [rejection, other] };
    assert.equal(
      inspectLanding({ ...input, pr: { ...pr, conversation } }).next,
      "address-blockers",
    );
  }

  const conversation = { ...pr.conversation, comments: [approval, rejection] };
  assert.equal(inspectLanding({ ...input, pr: { ...pr, conversation } }).next, "inspect-feedback");
});

function queueExamples() {
  const command = {
    ...summary,
    id: "5",
    kind: "issue-comment",
    author: "operator",
    body: "@mergifyio queue",
  };

  const pending = { ...pr, conversation: { ...pr.conversation, comments: [summary, command] } };

  const report = {
    ...command,
    id: "6",
    author: "mergify",
    createdAt: "2026-12-10T00:01:00Z",
    body: '-*- Mergify Payload -*-\n{"version":1,"state":"queued"}\n-*- Mergify Payload End -*-',
  };

  const queued = {
    ...pr,
    conversation: { ...pr.conversation, comments: [summary, command, report] },
  };

  return { command, report, pending, queued };
}

void test("a checking report needs a queue entry timestamp and a pending Mergify check", () => {
  const { command, report, queued } = queueExamples();
  const queueCheck = { name: "Mergify Merge Queue", status: "pending" };

  // Reduced from Mergify's waiting-for-batch report on #775.
  const entry = {
    version: 1,
    state: "checking",
    queued_at: "2026-12-16T19:44:56.632927+00:00",
    step: "waiting_for_batch",
  };

  function snapshot(payload: { queued_at?: string | null; dequeue_reason?: { code: string } }) {
    const body = `-*- Mergify Payload -*-\n${JSON.stringify(payload)}\n-*- Mergify Payload End -*-`;

    const comments = [
      summary,
      { ...command, createdAt: "2026-12-16T19:44:55Z" },
      { ...report, body, createdAt: "2026-12-16T19:44:57Z" },
    ];

    return {
      ...queued,
      checks: { ...pr.checks, pending: 1 },
      checkRuns: [check, queueCheck],
      conversation: { ...pr.conversation, comments },
    };
  }

  const active = snapshot(entry);
  const result = inspectLanding({ ...input, pr: active });
  assert.equal(result.next, "await-merge");
  assert.equal(
    inspectLanding({ ...input, requested: { ...requested, goal: "queue" }, pr: active }).next,
    "queued",
  );

  for (const ambiguous of [
    snapshot({ ...entry, queued_at: undefined }),
    snapshot({ ...entry, queued_at: null }),
    snapshot({ ...entry, queued_at: "invalid" }),
    snapshot({ ...entry, queued_at: "2027-02-31T12:00:00Z" }),
    snapshot({ ...entry, queued_at: "2026-12-09T12:00:00Z" }),
    snapshot({ ...entry, dequeue_reason: { code: "CHECKS_FAILED" } }),
    { ...active, checks: { ...active.checks, incomplete: true } },
    { ...active, checkRuns: [check] },
    { ...active, checkRuns: [check, { ...queueCheck, status: "neutral" }] },
    { ...active, checkRuns: [check, { ...queueCheck, placeholder: true }] },
    { ...active, checkRuns: [check, queueCheck, { ...queueCheck, status: "failure" }] },
  ]) {
    assert.equal(inspectLanding({ ...input, pr: ambiguous }).next, "reconcile-snapshot");
  }

  const pushed = { ...active, headSha: "def5678" };
  const stale = inspectLanding({ ...input, pr: pushed, previous: result.queue.receipt });
  assert.equal(stale.next, "revalidate-head");
  assert.equal(
    inspectLanding({
      pr: pushed,
      requested: { ...requested, headSha: pushed.headSha },
      previous: stale.queue.receipt,
    }).next,
    "reconcile-snapshot",
  );
});

void test("incomplete reads after a push cannot revive an earlier request", () => {
  const { command, pending, queued } = queueExamples();

  for (const active of [pending, queued]) {
    const previous = inspectLanding({ ...input, pr: active }).queue.receipt;
    const pushed = { ...active, headSha: "def5678" };
    const target = { ...requested, headSha: pushed.headSha, goal: "queue" } as const;
    const newReview = inspectLanding({ requested: target, pr: pushed }).reviewKey;
    assert.ok(newReview);

    for (const partial of [
      { ...pushed, conversation: { ...pushed.conversation, truncated: true } },
      { ...pushed, checks: { ...pushed.checks, incomplete: true } },
      { ...pushed, conversation: { ...pr.conversation, comments: [] } },
    ]) {
      const first = inspectLanding({ ...input, previous, pr: partial });
      assert.equal(first.next, "revalidate-head");

      const again = inspectLanding({
        requested: target,
        previous: first.queue.receipt,
        pr: partial,
      });

      assert.equal(again.next, "reconcile-snapshot");

      const complete = inspectLanding({
        requested: target,
        reviewed: newReview,
        previous: again.queue.receipt,
        pr: pushed,
      });

      assert.equal(complete.next, "reconcile-snapshot");

      const retry = { ...command, id: "7", createdAt: "2026-12-10T00:02:00Z" };

      const conversation = {
        ...active.conversation,
        comments: [...active.conversation.comments, retry],
      };

      const replacement = inspectLanding({
        requested: target,
        reviewed: newReview,
        previous: complete.queue.receipt,
        pr: { ...pushed, conversation },
      });

      assert.equal(replacement.next, "await-queue-confirmation");
    }
  }
});

for (const missingCommand of [false, true]) {
  for (const order of [
    "one read",
    "retry after push",
    "retry before push",
    "retry on first read",
  ]) {
    const history = missingCommand ? "report alone" : "command and report";

    void test(`an ignored retry cannot revive stale evidence (${history}, ${order})`, () => {
      const { command, report, queued } = queueExamples();
      const previous = inspectLanding({ ...input, pr: queued }).queue.receipt;
      const pushed = { ...queued, headSha: "def5678" };
      const target = { ...requested, headSha: pushed.headSha, goal: "queue" } as const;
      const newReview = inspectLanding({ requested: target, pr: pushed }).reviewKey;
      assert.ok(newReview);

      const partial = { ...pushed, conversation: { ...pushed.conversation, truncated: true } };
      const stale = inspectLanding({ ...input, previous, pr: partial }).queue.receipt;
      const retry = { ...command, id: "7", createdAt: "2026-12-10T00:02:00Z" };

      const ignored = {
        ...report,
        id: "8",
        createdAt: "2026-12-10T00:03:00Z",
        body: "Command `queue` ignored because it is already running from a previous command.",
      };

      const comments = missingCommand ? [summary, report] : [summary, command, report];

      const read = (receipt: typeof stale, ...events: typeof comments) =>
        inspectLanding({
          requested: target,
          reviewed: newReview,
          previous: receipt,
          pr: {
            ...pushed,
            conversation: { ...pushed.conversation, comments: [...comments, ...events] },
          },
        });

      assert.equal(read(stale).next, "reconcile-snapshot");
      let before = order === "retry after push" ? read(stale, retry).queue.receipt : stale;

      if (order === "retry before push" || order === "retry on first read") {
        const sameHead = (events: typeof comments, receipt?: typeof previous) =>
          inspectLanding({
            ...input,
            requested: { ...requested, goal: "queue" },
            previous: receipt,
            pr: { ...queued, conversation: { ...queued.conversation, comments: events } },
          });

        const pending = sameHead(
          [summary, command, report, retry],
          order === "retry before push" ? previous : undefined,
        );

        assert.equal(pending.next, "await-queue-confirmation");
        const original = sameHead([...comments, retry, ignored], pending.queue.receipt);
        assert.equal(original.next, "queued");
        before = inspectLanding({ ...input, previous: pending.queue.receipt, pr: partial }).queue
          .receipt;
      } else {
        const accepted = { ...report, id: "9", createdAt: "2026-12-10T00:03:00Z" };
        assert.equal(read(before, retry, accepted).next, "queued");
      }

      const result = read(before, retry, ignored);
      assert.equal(result.next, "reconcile-snapshot");
      assert.equal(read(result.queue.receipt, retry, ignored).next, "reconcile-snapshot");

      const replacement = { ...command, id: "10", createdAt: "2026-12-10T00:04:00Z" };
      const fresh = { ...report, id: "11", createdAt: "2026-12-10T00:05:00Z" };
      assert.equal(read(result.queue.receipt, retry, ignored, replacement, fresh).next, "queued");
    });
  }
}

void test("a pending request, queue handoff, GitHub merge and requested release are distinct", () => {
  const { command, report, pending, queued } = queueExamples();
  assert.equal(inspectLanding({ ...input, pr: pending }).next, "await-queue-confirmation");
  assert.equal(
    inspectLanding({ ...input, pr: queued, requested: { ...requested, goal: "queue" } }).next,
    "queued",
  );
  assert.equal(inspectLanding({ ...input, pr: queued }).next, "await-merge");
  const previous = inspectLanding({ ...input, pr: queued }).queue.receipt;
  const pushed = { ...queued, headSha: "def5678" };
  const stale = inspectLanding({ ...input, pr: pushed, previous });
  assert.equal(stale.next, "revalidate-head");
  assert.equal(
    inspectLanding({
      pr: pushed,
      previous: stale.queue.receipt,
      requested: { ...requested, headSha: pushed.headSha, goal: "queue" },
    }).next,
    "reconcile-snapshot",
  );
  const dequeued = { ...report, body: report.body.replace('"queued"', '"dequeued"') };
  const conversation = { ...pr.conversation, comments: [summary, command, dequeued] };
  assert.equal(
    inspectLanding({ ...input, previous, pr: { ...pr, conversation } }).next,
    "address-blockers",
  );
  assert.equal(
    inspectLanding({ ...input, pr: { ...queued, checks: { ...pr.checks, failed: ["Android"] } } })
      .next,
    "address-blockers",
  );
  assert.equal(
    inspectLanding({ ...input, pr: { ...queued, state: "closed" } }).next,
    "closed-without-merge",
  );
  const merged = { ...queued, state: "merged" } satisfies Input["pr"];
  assert.equal(inspectLanding({ ...input, pr: merged }).next, "merged");
  assert.equal(
    inspectLanding({ ...input, pr: merged, requested: { ...requested, goal: "release" } }).next,
    "verify-release",
  );
});

// Pullfrog includes previous and current commits. T3 strips the structured
// commit on some hosts, but preserves this metadata in submitted reviews.
function advisory(id: string, head: string) {
  return {
    ...summary,
    id,
    author: "pullfrog",
    createdAt: `2026-12-10T00:00:0${id}Z`,
    body: `> ℹ️ No blocking issues — one ordering remains.

**Reviewed changes** since 1234567.

<!--
Pullfrog review metadata. These findings were written against ${head};
- Head: feature/example (${head})
-->

### Non-blocking

- Consider reporting the current queue position.
<!-- PULLFROG_DIVIDER_DO_NOT_REMOVE_PLZ -->
[View workflow run](https://example.test/${id})`,
  };
}

const first = advisory("1", "1111111");
const second = advisory("2", "2222222");
const third = advisory("3", "3333333");

function withReviews(...comments: Review[]) {
  return { ...pr, conversation: { ...pr.conversation, comments } };
}

void test("two distinct Pullfrog heads get a pass each, even with repeated runs or reversed pages", () => {
  const review = inspectLanding({ requested, pr: withReviews(first) });
  const rerun = { ...advisory("4", "1111111"), author: "pullfrog[bot]", commitSha: "1".repeat(40) };

  const again = inspectLanding({
    requested,
    reviewed: review.reviewKey,
    pr: withReviews(rerun, first),
  });

  assert.equal(again.next, "verify-queue-gates");
  assert.equal(again.pullfrog?.rounds, 1);

  const followup = inspectLanding({
    requested,
    reviewed: review.reviewKey,
    pr: withReviews(second, first),
  });

  assert.equal(followup.next, "inspect-feedback");
  assert.equal(followup.pullfrog?.rounds, 2);

  const next = { ...withReviews(third, rerun, second, first), headSha: "3333333" };
  const acknowledged = { ...input, reviewed: followup.reviewKey, pr: next };
  assert.equal(inspectLanding(acknowledged).next, "revalidate-head");

  const synced = inspectLanding({
    ...acknowledged,
    requested: { ...requested, headSha: next.headSha },
  });

  assert.equal(synced.next, "verify-queue-gates");
  assert.deepEqual(synced.pullfrog, { rounds: 3, deferred: ["3"], unverified: [] });
});

void test("only explicit nonblocking Pullfrog summaries qualify for deferral", () => {
  const reviewed = inspectLanding({ requested, pr: withReviews(first, second) }).reviewKey;

  for (const other of [
    { ...third, author: "maintainer" },
    { ...third, kind: "issue-comment" },
    { ...third, kind: "review-comment" },
    { ...third, reviewState: null },
    { ...third, body: third.body.replace("ℹ️ No blocking issues", "[!IMPORTANT]") },
    { ...third, body: third.body + "\n### Blocking\nA regression" },
    { ...third, body: third.body + "\n[!WARNING]" },
    { ...third, body: third.body + "\nP1 data loss" },
    { ...third, body: third.body + "\n**Blocking:** lost edits under load" },
    { ...third, body: third.body + "\nDo not merge this yet" },
    { ...third, editedAt: "2026-12-10T00:01:00Z", body: third.body + "\nNew finding" },
    { ...third, body: "Unknown review format" },
    { ...third, createdAt: second.createdAt },
  ]) {
    const update = inspectLanding({ requested, reviewed, pr: withReviews(first, second, other) });
    assert.equal(update.next, "inspect-feedback");
    assert.deepEqual(update.pullfrog?.deferred, []);
  }

  const request = { ...third, reviewState: "CHANGES_REQUESTED" };
  const blocked = inspectLanding({ requested, reviewed, pr: withReviews(first, second, request) });
  assert.equal(blocked.next, "address-blockers");
  assert.deepEqual(blocked.pullfrog?.deferred, []);

  const complete = withReviews(first, second, third);
  const inline = { ...thread, comments: [summary, third] };
  const conversation = { ...complete.conversation, reviewThreads: [inline] };
  assert.equal(
    inspectLanding({ requested, reviewed, pr: { ...complete, conversation } }).next,
    "inspect-feedback",
  );
});

void test("missing and contradictory commit identities stay actionable without inflating the limit", () => {
  const missing = { ...third, body: "> ℹ️ No blocking issues\n\n### Non-blocking\n- Advisory" };
  const reviewed = inspectLanding({ requested, pr: withReviews(first, second) }).reviewKey;

  for (const review of [
    missing,
    { ...third, commitSha: "4".repeat(40) },
    { ...third, body: third.body.replace("(3333333)", "(4444444)") },
    { ...third, createdAt: "invalid" },
  ]) {
    const wake = inspectLanding({ requested, reviewed, pr: withReviews(first, second, review) });
    assert.equal(wake.next, "inspect-feedback");
    assert.deepEqual(wake.pullfrog, { rounds: 2, deferred: [], unverified: ["3"] });
  }

  const supplied = inspectLanding({
    requested,
    reviewed,
    pr: withReviews(first, second, missing),
    reviewCommits: { "3": "3".repeat(40) },
  });

  assert.equal(supplied.next, "verify-queue-gates");
  assert.deepEqual(supplied.pullfrog?.deferred, ["3"]);
});

void test("resolving a failed queue report only unblocks the specified attempt", () => {
  const { command, report } = queueExamples();

  for (const body of [report.body.replace('"queued"', '"dequeued"'), "Queue command cancelled"]) {
    const failed = withReviews(summary, command, { ...report, body });

    for (const resolvedRequest of [undefined, "", command.id, "different"]) {
      assert.equal(
        inspectLanding({ ...input, pr: failed, resolvedRequest }).next,
        "address-blockers",
      );
    }

    const resolved = { ...input, pr: failed, resolvedRequest: report.id };
    assert.equal(inspectLanding(resolved).next, "verify-queue-gates");
    assert.equal(
      inspectLanding({ ...resolved, pr: { ...failed, isDraft: true } }).next,
      "address-blockers",
    );
  }
});

void test("only the previous Mergify failure with verified provenance can be retried", () => {
  const { command, report, queued } = queueExamples();
  const body = report.body.replace('"queued"', '"dequeued"');
  const failed = withReviews(summary, command, { ...report, body });

  const merge = {
    name: "Mergify Merge Queue",
    status: "failure",
    required: false,
    url: "https://dashboard.mergify.com/orgs/HorusGoul/repos/trizum/activity-log?pull_request=42",
  };

  const retry = {
    ...input,
    resolvedRequest: report.id,
    pr: { ...failed, checks: { failed: [merge.name], pending: 0 }, checkRuns: [check, merge] },
  };

  assert.equal(inspectLanding(retry).next, "verify-queue-gates");
  assert.equal(inspectLanding({ ...retry, resolvedRequest: "other" }).next, "address-blockers");

  for (const checkRuns of [
    [merge, merge],
    [{ ...merge, required: true }],
    [{ ...merge, required: undefined }],
    [{ ...merge, url: merge.url.replace("42", "43") }],
    [{ ...merge, url: undefined }],
    [{ ...merge, url: merge.url.replace("dashboard.mergify.com", "example.com") }],
    [{ ...merge, status: "action-required" }],
    [merge, { ...check, status: "failure" }],
  ]) {
    const update = inspectLanding({ ...retry, pr: { ...retry.pr, checkRuns } });
    assert.equal(update.next, "address-blockers");
  }

  const otherFailures = { failed: [merge.name, "E2E"], pending: 0 };
  assert.equal(
    inspectLanding({ ...retry, pr: { ...retry.pr, checks: otherFailures } }).next,
    "address-blockers",
  );
  assert.equal(
    inspectLanding({ ...retry, pr: { ...queued, checkRuns: [merge] } }).next,
    "reconcile-snapshot",
  );
});

void test("routine bot refreshes preserve triage only after validating the new head", () => {
  const sha = "a".repeat(40);
  const nextSha = "b".repeat(40);
  const notice = { ...summary, id: "notice", kind: "issue-comment", reviewState: null };

  const changes = {
    ...notice,
    author: "changeset-bot",
    body:
      "### ⚠️ No Changeset found\n\nLatest commit: " +
      sha +
      "\n\nMerging this PR will not cause a version bump for any packages.\n\n[Add](https://github.com/HorusGoul/trizum/new/feature?filename=.changeset/red-cat.md&value=patch)",
  };

  const pass = {
    ...notice,
    author: "github-actions[bot]",
    id: "visual",
    body:
      "<!-- trizum-visual-regression -->\n### Visual regression report\n\nCommit: `" +
      sha +
      "` · [Run (attempt 1)](https://github.com/HorusGoul/trizum/actions/runs/50/attempts/1) · [Full report (download)](https://github.com/HorusGoul/trizum/actions/runs/50/artifacts/80)\n\n**All 80 visual comparisons passed.** Previous failure images have been cleared.",
  };

  const preview = {
    ...notice,
    author: "github-actions",
    id: "preview",
    body: "<!-- trizum-pwa-preview -->\nPWA preview (pr-42): https://pr-42-trizum.horusdev.workers.dev",
  };

  const snapshot = (headSha: string, comments: Review[]) => ({
    ...pr,
    headSha,
    conversation: { ...pr.conversation, comments: [summary, ...comments] },
  });

  const old = { ...requested, headSha: sha };
  const first = inspectLanding({ requested: old, pr: snapshot(sha, [changes, pass]) });

  const refreshed = [changes, pass, preview].map((item) => ({
    ...item,
    editedAt: "2026-12-11T00:00:00Z",
    body: item.body
      .replace(sha, nextSha)
      .replaceAll("/50/", "/51/")
      .replace("red-cat", "new-key")
      .replace("attempt 1", "attempt 2")
      .replace("attempts/1", "attempts/2"),
  }));

  const inspect = (comments: Review[], target = { ...requested, headSha: nextSha }) =>
    inspectLanding({
      requested: target,
      pr: snapshot(nextSha, comments),
      reviewed: first.reviewKey,
    }).next;

  assert.equal(inspect(refreshed, old), "revalidate-head");
  assert.equal(inspect(refreshed), "verify-queue-gates");

  for (const [index, body] of [
    [0, changes.body.replace("No Changeset found", "Changeset found")],
    [1, pass.body.replace("80 visual comparisons passed", "1 comparison failed")],
    [1, pass.body.replace("80 visual comparisons passed", "70 visual comparisons passed")],
    [1, pass.body + "\nUnexpected finding"],
    [2, preview.body + "\n## Codex Review — blocking"],
  ] as const) {
    assert.equal(inspect(refreshed.with(index, { ...refreshed[index], body })), "inspect-feedback");
  }

  assert.equal(
    inspect(refreshed.with(0, { ...refreshed[0], author: "human" })),
    "inspect-feedback",
  );
});
