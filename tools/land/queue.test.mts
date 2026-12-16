/// <reference types="node" />

import assert from "node:assert/strict";
import { test } from "node:test";
import { inspectQueue, type Snapshot } from "./queue.mts";

const repo = "https://github.com/HorusGoul/trizum";
const command = "@mergifyio queue";

function comment(id: string, createdAt: string, body: string, author = "mergify") {
  return { kind: "issue-comment", id, createdAt, body, author };
}

function snapshot(number: number, headSha: string, ...comments: ReturnType<typeof comment>[]) {
  return {
    url: `${repo}/pull/${number}`,
    state: "open",
    headSha,
    checks: {},
    checkRuns: [],
    conversation: { comments, truncated: false, nextCursor: null },
  } satisfies Snapshot;
}

function payload(state: string) {
  return `<!---
DO NOT EDIT
-*- Mergify Payload -*-
{"version":1,"state":"${state}"}
-*- Mergify Payload End -*-
-->`;
}

// Reduced issue histories. The same status comment is edited throughout an attempt.
const first = comment("7713963712", "2026-12-14T21:08:55Z", command, "operator");
const report = comment("status", "2026-12-14T21:09:01Z", payload("queued"));
const duplicate = comment("7714034558", "2026-12-14T21:11:35Z", command, "operator");

const ignored = comment(
  "reply",
  "2026-12-14T21:11:42Z",
  "> `queue`\n\n#### ☑️ Command `queue` ignored because it is already running from a previous command.",
);

const job = `${repo}/actions/runs/49394023768/job/152027234764`;

function checking(queuedAt: string) {
  const body = payload("checking").replace('"checking"', `"checking","queued_at":"${queuedAt}"`);

  return { ...report, body };
}

const pendingCheck = { name: "Mergify Merge Queue", status: "pending" };

function read(pr: Snapshot, previous?: Parameters<typeof inspectQueue>[1]) {
  const { receipt } = inspectQueue(pr, previous);
  const saved: typeof receipt = JSON.parse(JSON.stringify(receipt));

  return saved;
}

for (const page of [{ truncated: true }, { nextCursor: "next" }]) {
  const label = Object.keys(page)[0];
  const active = snapshot(724, "same", first, report);
  const retry = comment("retry", "2026-12-14T21:12:00Z", command, "operator");
  const fresh = { ...report, id: "fresh", createdAt: "2026-12-14T21:12:01Z" };
  const replacement = snapshot(724, "same", first, report, retry, fresh);

  function partial(...comments: typeof active.conversation.comments) {
    return { ...active, conversation: { ...active.conversation, ...page, comments } };
  }

  void test(`${label} retains a pending retry until an explicit reply or replacement`, () => {
    const pending = read(partial(duplicate), read(active));
    assert.equal(pending.state, "unknown");
    const older = read(partial(first, report), read(partial(), pending));
    const missing = read(active, older);
    assert.equal(missing.state, "unknown");
    assert.equal(missing.request, duplicate.id);
    assert.equal(missing.requestCreatedAt, duplicate.createdAt);
    assert.equal(read(active, missing).state, "unknown");
    const original = read(snapshot(724, "same", first, report, duplicate, ignored), missing);
    assert.equal(original.state, "queued");
    assert.equal(original.revalidationRequested, undefined);
    const accepted = read(replacement, missing);
    assert.equal(accepted.state, "queued");
    assert.equal(accepted.revalidationRequested, undefined);
  });

  void test(`${label} cannot confirm an attempt first observed during a head change`, () => {
    const idle = read(snapshot(724, "old"));
    const visible = read(partial(first, report), idle);
    assert.equal(visible.state, "unknown");
    const again = read(partial(), visible);
    const stale = read(active, again);
    assert.equal(stale.revalidationRequested, true);
    assert.equal(read(active, stale).revalidationRequested, true);
    const accepted = read(replacement, stale);
    assert.equal(accepted.state, "queued");
    assert.equal(accepted.revalidationRequested, undefined);
  });

  void test(`${label} keeps the same report when its command appears on another page`, () => {
    for (const prior of [undefined, read(active)]) {
      const reportOnly = read(partial(report), prior);
      const restored = read(active, reportOnly);
      assert.equal(restored.state, "queued");
      assert.equal(restored.revalidationRequested, undefined);
      const unrelated = snapshot(724, "same", first, { ...report, id: "different" });
      assert.equal(read(unrelated, reportOnly).state, "unknown");
    }

    const latest = read(partial(fresh), read(replacement));
    assert.equal(read(snapshot(724, "same", first, report, fresh), latest).state, "unknown");
    assert.equal(read(replacement, latest).state, "queued");

    const idle = read(snapshot(724, "old"));
    const commandOnly = read(partial(first), idle);
    const missing = read(snapshot(724, "same", report), commandOnly);
    assert.equal(missing.revalidationRequested, true);

    const retryOnly = read(partial(duplicate), idle);
    const fallback = read(snapshot(724, "same", first, report, duplicate, ignored), retryOnly);
    assert.equal(fallback.revalidationRequested, true);
    assert.equal(read(replacement, fallback).revalidationRequested, undefined);
  });
}

void test("incomplete reads retain visible attempts behind a duplicate without confirming them", () => {
  const entry = checking(report.createdAt);
  const active = { ...snapshot(724, "old", first, entry, duplicate), checkRuns: [pendingCheck] };

  const pushed = {
    ...snapshot(724, "new"),
    conversation: { comments: [], truncated: true, nextCursor: null },
  };

  const final = { ...snapshot(724, "new", entry, duplicate, ignored), checkRuns: [pendingCheck] };

  for (const initial of [
    active,
    { ...active, checks: { incomplete: true } },
    { ...active, checkRuns: undefined },
    { ...active, conversation: { ...active.conversation, truncated: true } },
  ]) {
    const observed = inspectQueue(initial).receipt;
    assert.equal(observed.state, initial === active ? "pending" : "unknown");
    const partial = inspectQueue(pushed, observed).receipt;
    assert.equal(partial.state, "unknown");
    const stale = inspectQueue(final, partial).receipt;
    assert.equal(stale.revalidationRequested, true);
    assert.equal(inspectQueue(final, stale).receipt.revalidationRequested, true);

    const retry = comment("retry", "2026-12-14T21:12:00Z", command, "operator");
    const fresh = { ...checking(retry.createdAt), id: "fresh", createdAt: "2026-12-14T21:12:01Z" };
    const replacement = snapshot(724, "new", ...final.conversation.comments, retry, fresh);
    const confirmed = inspectQueue({ ...replacement, checkRuns: [pendingCheck] }, stale).receipt;
    assert.equal(confirmed.state, "queued");
    assert.equal(confirmed.revalidationRequested, undefined);
  }
});

void test("deleting a command cannot relax its report's timestamp check", () => {
  for (const queuedAt of ["2026-12-07T21:09:01Z", report.createdAt]) {
    const entry = checking(queuedAt);
    const expected = queuedAt === report.createdAt ? "queued" : "unknown";
    const active = { ...snapshot(724, "old", first, entry), checkRuns: [pendingCheck] };
    const observed = inspectQueue(active).receipt;
    assert.equal(observed.state, expected);
    const without = { ...snapshot(724, "old", entry), checkRuns: [pendingCheck] };
    const missing = inspectQueue(without, observed).receipt;
    assert.equal(missing.state, expected);
    assert.equal(inspectQueue(without, missing).receipt.state, expected);
    assert.equal(
      inspectQueue(without, { ...observed, history: undefined }).receipt.state,
      expected,
    );

    const partial = inspectQueue({ ...active, checks: { incomplete: true } }).receipt;
    assert.equal(partial.state, "unknown");
    const pending = inspectQueue(snapshot(724, "old", entry, duplicate), partial).receipt;
    const fallback = snapshot(724, "old", entry, duplicate, ignored);
    assert.equal(
      inspectQueue({ ...fallback, checkRuns: [pendingCheck] }, pending).receipt.state,
      expected,
    );
  }
});

void test("older receipts keep pending and invalidated IDs on the same PR only", () => {
  const pending = inspectQueue(snapshot(724, "old", first, report, duplicate)).receipt;
  const legacy = { ...pending, history: undefined, earlier: [first.id, report.id] };
  const current = snapshot(724, "new", report, duplicate, ignored);
  const stale = inspectQueue(current, legacy).receipt;
  assert.equal(inspectQueue(current, stale).receipt.revalidationRequested, true);
  const invalidated = { ...legacy, headSha: "new", earlier: [], invalidated: [report.id] };
  assert.equal(inspectQueue(current, invalidated).receipt.revalidationRequested, true);
  assert.equal(
    inspectQueue(snapshot(723, "new", report), invalidated).receipt.revalidationRequested,
    undefined,
  );
});

const failed = {
  ...report,
  editedAt: "2026-12-14T21:41:54Z",
  body: `<!---
-*- Mergify Payload -*-
{"version":1,"state":"dequeued","dequeue_reason":{"code":"CHECKS_FAILED","checks":["Check Android"]}}
-*- Mergify Payload End -*-
-->
<!-- mergify:report {"timeline":[{"title":"Passed","status":"done","detail":"draft #730"},{"title":"Checks failed","status":"failed","detail":"draft #731"},{"title":"[Check Android](${job})","status":"failed"}]} -->`,
};

void test("#724 keeps the original request when the second command was ignored", () => {
  const active = inspectQueue(snapshot(724, "21cabff", first, report));
  assert.equal(active.receipt.state, "queued");
  assert.equal(active.next, undefined);

  const wake = inspectQueue(
    snapshot(724, "21cabff", ignored, first, duplicate, report),
    active.receipt,
  );

  assert.deepEqual(wake.receipt, active.receipt);
  assert.equal(wake.changed, false);
  assert.equal(wake.next, undefined);
  const beforeReply = inspectQueue(snapshot(724, "21cabff", first, report, duplicate));

  const afterReply = inspectQueue(
    snapshot(724, "21cabff", first, report, duplicate, ignored),
    beforeReply.receipt,
  );

  assert.deepEqual(afterReply.receipt, active.receipt);
});

void test("#724 surfaces the failed batch once, then tracks a distinct replacement", () => {
  const pr = snapshot(724, "21cabff", first, failed, duplicate, ignored);
  const failure = inspectQueue(pr);
  assert.equal(failure.receipt.state, "failed");
  assert.equal(failure.receipt.request, first.id);
  assert.equal(
    failure.receipt.evidence,
    `CHECKS_FAILED · Check Android · ${repo}/pull/731 · ${job}`,
  );
  assert.match(failure.next ?? "", /resolve/);
  assert.equal(inspectQueue(pr, failure.receipt).next, undefined);

  pr.conversation.comments.push(comment("7714829270", "2026-12-14T21:41:46Z", command, "operator"));
  const replacement = inspectQueue(pr, failure.receipt);
  assert.equal(replacement.receipt.state, "pending");
  assert.equal(replacement.receipt.request, "7714829270");
  assert.equal(replacement.receipt.evidence, undefined);
});

void test("#724 a missing retry cannot revive a previous failure", () => {
  const pr = snapshot(724, "21cabff", first, failed, duplicate, ignored);
  const retry = comment("7714829270", "2026-12-14T21:41:46Z", command, "operator");
  const pending = inspectQueue(snapshot(724, "21cabff", ...pr.conversation.comments, retry));
  const missing = inspectQueue(pr, pending.receipt);
  assert.equal(missing.receipt.state, "unknown");
  assert.equal(missing.receipt.request, retry.id);
  assert.equal(missing.receipt.evidence, undefined);
  assert.match(missing.next ?? "", /Reconcile/);
  assert.equal(inspectQueue(pr, missing.receipt).changed, false);

  pr.conversation.comments.push(comment("later", "2026-12-14T21:45:00Z", command, "operator"));
  const newer = inspectQueue(pr, missing.receipt);
  assert.equal(newer.receipt.state, "pending");
  assert.equal(newer.receipt.request, "later");
});

void test("#724 a push revalidates the head without repeating an unchanged failure", () => {
  const failure = inspectQueue(snapshot(724, "21cabff", first, failed));
  const pr = snapshot(724, "dd39aad7", first, failed);
  const pushed = inspectQueue(pr, failure.receipt);
  assert.equal(pushed.receipt.state, "failed");
  assert.equal(pushed.receipt.evidence, failure.receipt.evidence);
  assert.match(pushed.next ?? "", /Revalidate checks and reviews/);
  const repeated = inspectQueue(pr, pushed.receipt);
  assert.equal(repeated.changed, false);
  assert.equal(repeated.next, undefined);

  const updated = { ...failed, body: failed.body.replace("152027234764", "152027234765") };
  assert.match(
    inspectQueue(snapshot(724, "dd39aad7", first, updated), failure.receipt).next ?? "",
    /Investigate/,
  );

  const retry = snapshot(
    724,
    "dd39aad7",
    { ...first, id: "replacement", createdAt: "2026-12-14T21:08:59Z" },
    failed,
  );

  assert.match(inspectQueue(retry, failure.receipt).next ?? "", /Investigate/);
});

void test("#692 a push invalidates the pending request even before the cancellation arrives", () => {
  const request = comment("7455011149", "2026-12-06T09:18:03Z", command, "operator");
  const pending = inspectQueue(snapshot(692, "fb49c37", request));
  const pushed = snapshot(692, "09a5272", request);
  const pushWake = inspectQueue(pushed, pending.receipt);
  assert.match(pushWake.next ?? "", /Revalidate/);
  pushed.conversation.comments.push(
    comment(
      "cancel",
      "2026-12-06T09:21:18Z",
      "> `queue`\n\n#### 🛑 The queue request has been cancelled: new commits were pushed",
    ),
  );
  const cancelled = inspectQueue(pushed, pending.receipt);
  assert.equal(cancelled.receipt.state, "cancelled");
  assert.equal(cancelled.receipt.headSha, "09a5272");
  assert.match(cancelled.next ?? "", /checks and reviews/);
  assert.equal(inspectQueue(pushed, pushWake.receipt).next, undefined);
  assert.equal(inspectQueue(pushed, cancelled.receipt).changed, false);
});

void test("clean handoff waits for GitHub confirmation and reports completion once", () => {
  const pr = snapshot(700, "abcdef0");
  assert.equal(inspectQueue(pr).receipt.state, "none");
  pr.conversation.comments.push(first);
  const pending = inspectQueue(pr);
  assert.equal(pending.receipt.state, "pending");
  assert.equal(pending.next, undefined);
  pr.conversation.comments.push(report);
  assert.equal(inspectQueue(pr).receipt.state, "queued");
  pr.conversation.comments.push(comment("done", "2026-12-14T21:12:00Z", payload("merged")));
  assert.equal(inspectQueue(pr).receipt.state, "unknown");
  const merged = { ...pr, state: "merged" } satisfies Snapshot;
  const result = inspectQueue(merged);
  assert.equal(result.receipt.state, "merged");
  assert.equal(result.next, undefined);
  assert.equal(inspectQueue(merged, result.receipt).changed, false);
  assert.equal(inspectQueue({ ...pr, state: "closed" }).receipt.state, "closed");
});

void test("missing, contradictory and inherited evidence cannot yield an empty history", () => {
  const pr = snapshot(723, "abc1234", report);
  assert.equal(inspectQueue(pr).receipt.state, "queued");

  for (const partial of [
    { ...pr, headSha: null },
    { ...pr, checks: { incomplete: true } },
    { ...pr, conversation: { ...pr.conversation, truncated: true } },
    { ...pr, checkRuns: [{ name: "Mergify Merge Queue", status: "failure" }] },
    snapshot(723, "abc1234", ignored),
    snapshot(723, "abc1234", first, { ...report, body: "Mergify Payload unreadable" }),
  ]) {
    assert.equal(inspectQueue(partial).receipt.state, "unknown");
  }
});

void test("a review or an imitation status cannot replace a queue request", () => {
  const pr = snapshot(
    724,
    "21cabff",
    first,
    { ...failed, author: "someone" },
    { ...ignored, kind: "review-comment" },
  );

  assert.equal(inspectQueue(pr).receipt.state, "pending");
});

void test("an unchecked Mergify invitation is not a request", () => {
  const control = comment(
    "control",
    "2026-12-16T12:33:42Z",
    "Tick the box to add this pull request to the merge queue (same as `@mergifyio queue`). If it does not match the queue conditions yet, it enters the queue once it does.\n\n- [ ] Queue this pull request once it meets the queue conditions <!-- mergify:queue-control:queue -->",
  );

  const check = { name: "Mergify Merge Queue", status: "neutral" };
  const pr = { ...snapshot(749, "6a08129", control), checkRuns: [check] };
  const idle = inspectQueue(pr);
  assert.equal(idle.receipt.state, "none");
  assert.equal(idle.receipt.request, null);
  assert.equal(idle.next, undefined);
  assert.equal(
    inspectQueue({ ...pr, checkRuns: [check, { ...check, status: "failure" }] }).receipt.state,
    "unknown",
  );
  assert.equal(
    inspectQueue({ ...pr, checkRuns: [{ ...check, status: "pending" }] }).receipt.state,
    "unknown",
  );
  assert.equal(inspectQueue(snapshot(749, "6a08129", first, control)).receipt.state, "pending");
  control.body = control.body.replace("[ ]", "[x]");
  assert.equal(inspectQueue(pr).receipt.state, "unknown");
});

void test("a disappearing command remains ambiguous across wakes on that PR only", () => {
  const pending = inspectQueue(
    snapshot(724, "21cabff", first, {
      ...report,
      body: payload("pending"),
    }),
  );

  assert.equal(pending.receipt.state, "pending");
  const empty = snapshot(724, "21cabff");
  const missing = inspectQueue(empty, pending.receipt);
  assert.equal(missing.receipt.state, "unknown");
  assert.equal(missing.receipt.request, first.id);
  assert.match(missing.next ?? "", /Reconcile/);
  assert.equal(inspectQueue(empty, missing.receipt).changed, false);
  assert.equal(inspectQueue(snapshot(723, "21cabff"), missing.receipt).receipt.state, "none");
});
