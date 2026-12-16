/// <reference types="node" />

import assert from "node:assert/strict";
import { test } from "node:test";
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
    "inspect-feedback",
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

void test("a pending request, queue handoff, GitHub merge and requested release are distinct", () => {
  const command = {
    ...summary,
    id: "5",
    kind: "issue-comment",
    author: "operator",
    body: "@mergifyio queue",
  };

  const pending = { ...pr, conversation: { ...pr.conversation, comments: [summary, command] } };
  assert.equal(inspectLanding({ ...input, pr: pending }).next, "await-queue-confirmation");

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
