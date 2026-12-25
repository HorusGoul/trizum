/// <reference lib="es2023" />
/// <reference types="node" />

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { informationalChecks } from "./checks.mts";
import { inspectPullfrog, type Review } from "./pullfrog.mts";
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
  conversation?: { comments?: Review[] | null; reviewThreads?: Thread[] | null } | null;
  checks: { failed: string[]; pending: number };
};

export type Input = {
  pr: PullRequest;
  previous?: Parameters<typeof inspectQueue>[1];
  requested?: { url: string; headSha: string; goal: "queue" | "merge" | "release" };
  reviewed?: string;
  reviewCommits?: Record<string, string>;
  resolvedRequest?: string;
};

// Keep outcomes and unexpected text in the key. Only volatile fields from
// recognized service notices may change without another feedback decision.
function noticeKey(item: Comment, url: string) {
  if (item.kind !== "issue-comment") return;

  const author = item.author?.replace(/\[bot\]$/, "");
  const body = item.body.trim();

  if (
    author === "changeset-bot" &&
    /^### ⚠️ No Changeset found\n\nLatest commit: [a-f0-9]{40}\n\nMerging this PR will not cause a version bump for any packages\./.test(
      body,
    )
  ) {
    return body
      .replace(/Latest commit: [a-f0-9]{40}/, "Latest commit")
      .replace(/\?filename=\.changeset\/[a-z-]+\.md&value=/, "?value=");
  }

  if (author !== "github-actions") return;

  const id = url.match(/\/pull\/(\d+)$/)?.[1];

  if (
    id &&
    body ===
      `<!-- trizum-pwa-preview -->\nPWA preview (pr-${id}): https://pr-${id}-trizum.horusdev.workers.dev`
  )
    return null;

  const [title, run, outcome, ...extra] = body.split("\n\n");

  if (
    title !== "<!-- trizum-visual-regression -->\n### Visual regression report" ||
    extra.length ||
    !/^\*\*All [1-9]\d* visual comparisons passed\.\*\* Previous failure images have been cleared\.$/.test(
      outcome ?? "",
    )
  )
    return;

  if (
    /^Commit: `[a-f0-9]{40}` · \[Run \(attempt \d+\)\]\(https:\/\/github\.com\/HorusGoul\/trizum\/actions\/runs\/\d+\/attempts\/\d+\)(?: · \[Full report \(download\)\]\(https:\/\/github\.com\/HorusGoul\/trizum\/actions\/runs\/\d+\/artifacts\/\d+\))?$/.test(
      run,
    )
  )
    return outcome;
}

// Head validation is separate. A revalidated push with the same feedback
// needs no new triage. Retargeting, edits and inline replies still do.
function reviewKey(
  pr: PullRequest,
  comments: Review[],
  threads: Thread[],
  pullfrog: ReturnType<typeof inspectPullfrog>,
) {
  const discussion = comments.flatMap((item) => {
    if (isQueueActivity(item)) return [];

    const notice = noticeKey(item, pr.url);

    if (notice === null) return [];

    if (notice) return [JSON.stringify(["notice", item.author, notice])];

    const summary = pullfrog.fingerprints.get(item);

    if (summary === null) return [];

    if (summary) return [summary];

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
    .update(
      JSON.stringify([pr.url, pr.baseBranch, [...new Set(discussion)].sort(), replies.sort()]),
    )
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

export function inspectLanding({
  pr,
  previous,
  requested,
  reviewed,
  reviewCommits,
  resolvedRequest,
}: Input) {
  const queue = inspectQueue(pr, previous);
  const state = queue.receipt.state;
  const blockers: string[] = [];
  const informational: string[] = [];
  let key: string | undefined;
  let pullfrog: ReturnType<typeof inspectPullfrog>["summary"] | undefined;

  function result(next: string) {
    return { queue, next, blockers, informational, reviewKey: key, pullfrog };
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

  const feedback = inspectPullfrog(comments, reviewCommits);
  pullfrog = feedback.summary;
  const previousFailure = state === "failed" || state === "cancelled";
  const resolved = previousFailure && !!resolvedRequest && resolvedRequest === queue.receipt.report;

  if (previousFailure && !resolved) {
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

  // The next queue command resets Mergify's failed attempt. Neither the name
  // alone nor an acknowledged report can excuse another app's failing check.
  const queueChecks = checks.filter((check) => check.name === "Mergify Merge Queue");
  const [queueCheck] = queueChecks;
  const target = pr.url.match(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)$/);

  const staleQueueCheck =
    resolved &&
    queueChecks.length === 1 &&
    queueCheck.required === false &&
    (queueCheck.status === "failure" || queueCheck.status === "cancelled") &&
    "url" in queueCheck &&
    target &&
    queueCheck.url ===
      `https://dashboard.mergify.com/orgs/${target[1]}/repos/${target[2]}/activity-log?pull_request=${target[3]}`;

  if (staleQueueCheck) failed.delete(queueCheck.name);

  // A failure to read and report, not a blocker. As above, the name alone cannot
  // excuse a check that did not run in this repository's workflows.
  const actions = target && `https://github.com/${target[1]}/${target[2]}/actions/runs/`;

  const optional = checks.filter(
    (check) =>
      actions &&
      informationalChecks.has(check.name) &&
      check.required !== true &&
      check.status === "failure" &&
      check.url?.startsWith(actions) &&
      checks.filter((other) => other.name === check.name).length === 1,
  );

  for (const check of optional) {
    failed.delete(check.name);
    informational.push(check.name);
  }

  for (const check of checks) {
    if (staleQueueCheck && check === queueCheck) continue;

    if (optional.includes(check)) continue;

    if (check.status === "success" || check.status === "pending") continue;

    if (check.status === "skipped" && allowedSkips.has(check.name)) continue;

    if (!check.required && (check.status === "skipped" || check.status === "neutral")) continue;
    failed.add(check.name);
  }

  for (const name of failed) blockers.push(`Check failed: ${name}.`);

  if (blockers.length) return result("address-blockers");

  key = reviewKey(pr, comments, reviewThreads, feedback);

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
