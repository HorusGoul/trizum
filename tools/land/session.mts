/// <reference types="node" />

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { inspectLanding, type Input } from "./status.mts";

type Log = { name: string; url: string | null; log: string | null; truncated: boolean };

type SessionInput = Omit<Input, "previous"> & {
  logs?: Log[];
  claimRerun?: string;
};

type State = {
  receipt?: Input["previous"];
  reviewed?: string;
  reruns?: string[];
};

// Match the failing job, never a generic 429 or an error from a different run.
// A classification is evidence for a bounded retry, never a successful check.
function infrastructure({ name, log, truncated }: Log) {
  if (
    !log ||
    truncated !== false ||
    /AssertionError|\b[1-9]\d* (?:tests? )?failed\b|\bFAIL\s|TS\d{4}:/.test(log)
  )
    return;

  if (
    name === "Build and smoke-test server images" &&
    /failed to fetch oauth token: unexpected status from POST request to https:\/\/auth\.docker\.io\/token: 429 Too Many Requests: too many failed login attempts/.test(
      log,
    )
  )
    return "Docker Hub login throttling";

  if (name === "Check Android") {
    // The Android wrapper can recover from a 429 before a real lint failure.
    const last = log.split(/Retrying Gradle once in \d+s\./).at(-1) ?? "";

    if (
      /Execution failed for task|> Task |BUILD SUCCESSFUL|Android Gradle retry exited with code 0|lint found \d+ errors?/i.test(
        last,
      )
    )
      return;

    if (
      /Could not GET 'https:\/\/repo\.maven\.apache\.org\/maven2\/[^'\n]+'\.\s*> Received status code 429 from server: Too Many Requests/.test(
        last,
      )
    )
      return "Maven Central throttling";
  }

  if (
    /^Check \((?:test|check|build)\)$/.test(name) &&
    /(?:ERR_PNPM_FETCH|sharp: Installation error|ERR_PNPM_META_FETCH_FAIL)[^\n]*(?:ETIMEDOUT|ECONNRESET|timed out)/i.test(
      log,
    )
  )
    return "Dependency download interrupted";
}

function retryCandidate({ pr, logs }: SessionInput, state: State) {
  const checks = pr.checkRuns;

  if (!checks || pr.checks.pending !== 0 || !logs?.length) return;

  // Aggregate failures repeat the underlying job. Accept only the matching
  // rollup or fail-fast matrix cancellations from the very same run.
  const failed = checks.filter(
    (check) =>
      check.status === "failure" &&
      check.name !== "Server Container" &&
      check.name !== "Mobile Sync (android)",
  );

  if (failed.length !== 1) return;
  const [job] = failed;
  const run = job.url?.match(/^(.*\/actions\/runs\/\d+\/job\/)\d+$/)?.[1];

  if (!run || !run.startsWith(pr.url.split("/pull/")[0] + "/actions/runs/")) return;

  const related = new Set([job.name]);

  for (const other of checks) {
    if (
      other === job ||
      other.status === "success" ||
      other.status === "skipped" ||
      other.status === "neutral"
    )
      continue;

    if (!other.url?.startsWith(run)) return;

    const matrix = /^Check \((?:test|check|build)\)$/;

    const cancelled =
      other.status === "cancelled" && matrix.test(job.name) && matrix.test(other.name);

    const rollup =
      other.status === "failure" &&
      ((job.name === "Check Android" && other.name === "Mobile Sync (android)") ||
        (job.name === "Build and smoke-test server images" && other.name === "Server Container"));

    if (!cancelled && !rollup) return;
    related.add(other.name);
  }

  if (pr.checks.failed.some((name) => !related.has(name))) return;
  const evidence = logs.find((item) => item.name === job.name && item.url === job.url);

  if (!evidence?.url) return;
  const reason = infrastructure(evidence);

  if (!reason) return;

  // A rerun gets a new job URL. Budget by PR head and check name instead.
  const key = pr.headSha + ":" + job.name;

  if (!state.reruns?.includes(key)) return { key, name: job.name, url: evidence.url, reason };
}

function decide(input: SessionInput, state: State) {
  const { pr, requested, reviewCommits, resolvedRequest } = input;
  const reviewed = input.reviewed ?? state.reviewed;

  const result = inspectLanding({
    pr,
    requested,
    reviewCommits,
    resolvedRequest,
    reviewed,
    previous: state.receipt,
  });

  // Carry queue history through partial reads. A later wake may come from another worktree.
  state.receipt = result.queue.receipt;

  if (result.reviewKey && input.reviewed === result.reviewKey) state.reviewed = result.reviewKey;

  const retry =
    result.next === "address-blockers" &&
    result.queue.receipt.state === "none" &&
    pr.mergeability === "mergeable" &&
    pr.isDraft === false &&
    result.blockers.every((blocker) => blocker.startsWith("Check failed: "))
      ? retryCandidate(input, state)
      : undefined;

  if (input.claimRerun) {
    if (!retry || input.claimRerun !== retry.url)
      throw new Error("No matching unclaimed rerun for this head and job.");

    (state.reruns ??= []).push(retry.key);
  }

  return { ...result, retry, claimed: Boolean(input.claimRerun) };
}

/** One short transaction across linked worktrees. Never store PR text, logs or permissions. */
export function session(input: SessionInput, database: string) {
  const db = new DatabaseSync(database, { timeout: 5000 });

  try {
    db.exec("CREATE TABLE IF NOT EXISTS land (url TEXT PRIMARY KEY, state TEXT NOT NULL) STRICT");
    db.exec("BEGIN IMMEDIATE");
    const { url } = input.pr;
    const row = db.prepare("SELECT state FROM land WHERE url = ?").get(url);
    const state: State = row ? JSON.parse(String(row.state)) : {};
    const result = decide(input, state);
    db.prepare("INSERT OR REPLACE INTO land VALUES (?, ?)").run(url, JSON.stringify(state));
    db.exec("COMMIT");

    return result;
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    encoding: "utf8",
  }).trimEnd();

  const input: SessionInput = JSON.parse(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(session(input, join(common, "trizum-land.sqlite"))) + "\n");
}
