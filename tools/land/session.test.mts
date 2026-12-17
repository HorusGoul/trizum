/// <reference types="node" />

import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { session } from "./session.mts";

type Input = Parameters<typeof session>[0];

const repo = "https://github.com/HorusGoul/trizum";
const run = repo + "/actions/runs/100/job/";
const requested = { url: repo + "/pull/500", headSha: "abc1234", goal: "merge" } as const;

const pr = {
  ...requested,
  state: "open",
  isDraft: false,
  unresolvedThreads: 0,
  mergeability: "mergeable",
  baseBranch: "main",
  conversation: { comments: [], reviewThreads: [], truncated: false, nextCursor: null },
  checks: { failed: [], pending: 0 },
  checkRuns: [],
} satisfies Input["pr"];

function database(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "trizum-session-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));

  return join(root, "db");
}

void test("only explicit feedback decisions survive process restarts and pushes never authorize a new target", (t) => {
  const db = database(t);
  const input = { pr, requested };
  const reviewed = session(input, db).reviewKey;
  assert.ok(reviewed);
  assert.equal(session(input, db).next, "inspect-feedback");
  assert.equal(session({ ...input, reviewed }, db).next, "await-checks");
  assert.equal(session(input, db).next, "await-checks");
  assert.equal(session({ pr }, db).next, "verify-authorization");
  const pushed = { ...pr, headSha: "different" };
  assert.equal(session({ requested, pr: pushed }, db).next, "revalidate-head");
  const moved = { ...pr, baseBranch: "elsewhere" };
  assert.equal(session({ requested, pr: moved }, db).next, "inspect-feedback");
});

void test("a missing command after a restart cannot trigger a duplicate", (t) => {
  const db = database(t);

  const command = {
    kind: "issue-comment",
    author: "operator",
    body: "@mergifyio queue",
    createdAt: "2026-12-10T00:00:00Z",
    id: "request",
  };

  const queued = { ...pr, conversation: { ...pr.conversation, comments: [command] } };
  assert.equal(session({ requested, pr: queued }, db).queue.receipt.state, "pending");
  assert.equal(session({ requested, pr }, db).next, "reconcile-snapshot");
});

const docker = "Build and smoke-test server images";

const rejection =
  "failed to fetch oauth token: unexpected status from POST request to https://auth.docker.io/token: 429 Too Many Requests: too many failed login attempts for username or IP address";

const maven =
  "Could not GET 'https://repo.maven.apache.org/maven2/example.pom'.\n  > Received status code 429 from server: Too Many Requests";

function failure(name: string, log: string, rollup?: string) {
  const url = run + "2";
  const checkRuns = [{ name, status: "failure", url }];

  if (rollup) checkRuns.push({ name: rollup, status: "failure", url: run + "3" });

  return {
    requested,
    pr: { ...pr, checkRuns, checks: { failed: checkRuns.map((check) => check.name), pending: 0 } },
    logs: [{ name, log, url, truncated: false }],
  };
}

void test("one retry claim per check and head, even when a rerun changes job IDs", (t) => {
  const db = database(t);

  for (const input of [
    failure(docker, rejection, "Server Container"),
    failure("Check Android", maven, "Mobile Sync (android)"),
    failure("Check (test)", "sharp: Installation error: connect ETIMEDOUT"),
  ]) {
    const status = session(input, db);
    assert.equal(status.next, "address-blockers");
    assert.equal(status.retry?.url, run + "2");
    const claim = { ...input, claimRerun: run + "2" };
    assert.equal(session(claim, db).claimed, true);
    assert.throws(() => session(claim, db), /unclaimed/);
    input.pr.checkRuns[0].url = input.logs[0].url = run + "4";
    assert.equal(session(input, db).retry, undefined);
  }
});

void test("unrelated, stale, partial, mixed and unverified failures cannot claim a retry", (t) => {
  const db = database(t);
  const input = failure(docker, rejection);
  const other = { name: "E2E", status: "failure", url: run + "3" };
  const retry = (value: Input) => session(value, db).retry;

  for (const log of [rejection + "\nAssertionError", "429 too many pulls", maven])
    assert.equal(retry(failure(docker, log)), undefined);
  assert.equal(retry({ ...input, requested: undefined }), undefined);
  assert.equal(retry({ ...input, requested: { ...requested, headSha: "stale" } }), undefined);
  assert.equal(retry({ ...input, logs: [{ ...input.logs[0], truncated: true }] }), undefined);
  assert.equal(retry({ ...input, logs: [{ ...input.logs[0], url: run + "4" }] }), undefined);
  assert.equal(
    retry({ ...input, pr: { ...input.pr, checkRuns: [...input.pr.checkRuns, other] } }),
    undefined,
  );
  assert.equal(retry({ ...input, pr: { ...input.pr, unresolvedThreads: 1 } }), undefined);
});

void test("only fail-fast cancellations from the same check matrix can accompany an install failure", (t) => {
  const db = database(t);
  const input = failure("Check (test)", "sharp: Installation error: connect ETIMEDOUT");
  const sibling = { name: "Check (build)", status: "cancelled", url: run + "3" };
  input.pr.checkRuns.push(sibling);
  input.pr.checks.failed.push(sibling.name);
  assert.equal(session(input, db).retry?.url, run + "2");
  sibling.url = run.replace("/100/", "/200/") + "3";
  assert.equal(session(input, db).retry, undefined);
});

void test("the Gradle retry must itself fail only on Maven throttling", (t) => {
  const db = database(t);

  const retry =
    maven + "\nMaven Central HTTP 429 resolving Android classpath. Retrying Gradle once in 30s.\n";

  const lint = "Execution failed for task ':app:lintDebug'.";

  for (const log of [
    maven + "\n" + lint,
    retry + lint,
    retry + maven + "\n" + lint,
    retry + "Android Gradle retry exited with code 0",
  ]) {
    assert.equal(session(failure("Check Android", log), db).retry, undefined);
  }

  assert.equal(
    session(
      failure("Check Android", retry + maven + "\nAndroid Gradle retry exited with code 1"),
      db,
    ).retry?.url,
    run + "2",
  );
});
