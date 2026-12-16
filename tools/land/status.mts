/// <reference lib="es2023" />
/// <reference types="node" />

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { inspectQueue, isQueueActivity, type Comment, type Snapshot } from "./queue.mts";

// Exact check-skipped exceptions in .mergify.yml. Gate and source verification
// still belongs to the operator, even for an allowed skip.
const allowedSkips = new Set([
  "Mobile Ruby (android)",
  "Mobile Ruby (ios)",
  "Check Android",
  "Mobile Sync (android)",
  "Mobile Sync (ios)",
]);

type Thread = {
  id: string;
  isResolved: boolean;
  moreComments: boolean;
  comments: { author: string | null; body: string; createdAt: string; editedAt?: string | null }[];
};

type PullRequest = Snapshot & {
  baseBranch: string;
  isDraft: boolean;
  mergeability: string;
  unresolvedThreads: number;
  unresolvedThreadsTruncated?: boolean | null;
  conversation?: { reviewThreads?: Thread[] | null } | null;
  checks: { failed: string[]; pending: number };
};

type Input = {
  pr: PullRequest;
  previous?: Parameters<typeof inspectQueue>[1];
  requested?: { url: string; headSha: string; goal: "queue" | "merge" | "release" };
  reviewed?: string;
};

// A triage decision survives check reruns. Changes to the target, summaries,
// inline replies (even on outdated lines) or discussion invalidate it.
function reviewKey(pr: PullRequest, comments: Comment[], threads: Thread[]) {
  const discussion = comments.flatMap((item) => {
    if (isQueueActivity(item)) return [];

    return [
      JSON.stringify([
        item.id,
        item.kind,
        item.author,
        item.reviewState,
        item.createdAt,
        item.editedAt,
        item.body,
      ]),
    ];
  });

  const replies = threads.map((thread) =>
    JSON.stringify([
      thread.id,
      thread.isResolved,
      thread.comments.map((item) => [item.author, item.createdAt, item.editedAt, item.body]),
    ]),
  );

  return createHash("sha256")
    .update(JSON.stringify([pr.url, pr.baseBranch, pr.headSha, discussion.sort(), replies.sort()]))
    .digest("hex");
}

function changesRequested(comments: Comment[]) {
  const approvals = new Map<string, number>();
  const requests: Comment[] = [];

  for (const item of comments) {
    if (item.kind !== "review") continue;
    const state = item.reviewState?.toUpperCase().replace(/[- ]/g, "_");

    if (state === "APPROVED" && item.author) {
      approvals.set(
        item.author,
        Math.max(approvals.get(item.author) ?? 0, Date.parse(item.createdAt)),
      );
    }

    if (state === "CHANGES_REQUESTED") requests.push(item);
  }

  const reviewers = new Set<string>();

  for (const request of requests) {
    const approval = request.author && approvals.get(request.author);

    if (approval && approval > Date.parse(request.createdAt)) continue;
    reviewers.add(request.author ?? "unknown reviewer");
  }

  return reviewers;
}

export function inspectLanding({ pr, previous, requested, reviewed }: Input) {
  const queue = inspectQueue(pr, previous);
  const state = queue.receipt.state;
  const blockers: string[] = [];
  let key: string | undefined;

  function result(next: string) {
    return { queue, next, blockers, reviewKey: key };
  }

  if (
    !requested ||
    !["queue", "merge", "release"].includes(requested.goal) ||
    !requested.url ||
    requested.url !== pr.url
  )
    return result("verify-authorization");

  if (state === "closed") return result("closed-without-merge");

  if (!pr.headSha || requested.headSha !== pr.headSha) return result("revalidate-head");

  if (state === "merged") return result(requested.goal === "release" ? "verify-release" : "merged");

  const { comments, reviewThreads } = pr.conversation ?? {};

  if (
    state === "unknown" ||
    (queue.receipt.request &&
      queue.receipt.revalidationRequested &&
      (state === "queued" || state === "pending")) ||
    !pr.baseBranch ||
    !Array.isArray(pr.checks.failed) ||
    !comments ||
    !reviewThreads ||
    pr.unresolvedThreadsTruncated ||
    reviewThreads.some((thread) => thread.moreComments !== false) ||
    !pr.checkRuns ||
    pr.checkRuns.some((check) => check.placeholder)
  ) {
    return result("reconcile-snapshot");
  }

  if (state === "failed" || state === "cancelled") {
    blockers.push("Inspect the previous request before any authorized retry.");
  }

  if (pr.isDraft !== false) blockers.push("Draft or missing draft status.");

  if (pr.mergeability === "conflicting") blockers.push("Merge conflict.");

  if (pr.unresolvedThreads !== 0 || reviewThreads.some((thread) => thread.isResolved !== true))
    blockers.push("Unresolved review threads.");

  for (const reviewer of changesRequested(comments))
    blockers.push(`Changes requested by ${reviewer}.`);

  const checks = pr.checkRuns;
  const failed = new Set(pr.checks.failed);

  for (const check of checks) {
    if (check.status === "success" || check.status === "pending") continue;

    if (check.status === "skipped" && allowedSkips.has(check.name)) continue;

    if (!check.required && (check.status === "skipped" || check.status === "neutral")) continue;
    failed.add(check.name);
  }

  for (const name of failed) blockers.push(`Check failed: ${name}.`);

  if (blockers.length) return result("address-blockers");

  key = reviewKey(pr, comments, reviewThreads);

  if (reviewed !== key) return result("inspect-feedback");

  if (state === "pending") return result("await-queue-confirmation");

  if (state === "queued") return result(requested.goal === "queue" ? "queued" : "await-merge");

  if (
    pr.mergeability !== "mergeable" ||
    !checks.some((check) => check.name !== "Mergify Merge Queue") ||
    pr.checks.pending !== 0 ||
    checks.some((check) => check.status === "pending")
  )
    return result("await-checks");

  // T3 cannot establish app ownership of checks, required approvals or stack coverage.
  return result("verify-queue-gates");
}

if (import.meta.main) {
  const input: Input = JSON.parse(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(inspectLanding(input)) + "\n");
}
