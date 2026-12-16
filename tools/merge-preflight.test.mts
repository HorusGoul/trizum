/// <reference types="node" />

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";

const script = join(import.meta.dirname, "merge-preflight.mts");

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "preflight-fixture-"));

  const env = {
    PATH: process.env.PATH,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
  };

  t.after(() => rmSync(cwd, { recursive: true, force: true }));

  function git(...args: string[]) {
    return execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  }

  function write(path: string, value: string) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), value + "\n");
  }

  function commit(value: string, ...paths: string[]) {
    for (const path of paths) {
      write(path, value);
    }

    git("add", ".");
    git("commit", "-qm", value);

    return git("rev-parse", "HEAD");
  }

  function check(status: number, ...args: string[]) {
    const result = spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: "utf8" });

    assert.equal(result.status, status, result.stdout + result.stderr);

    return result.stdout;
  }

  git("init", "--quiet", "--initial-branch=main", "--template=");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.invalid");
  git("remote", "add", "origin", ".");
  commit("initial", "shared");

  return { cwd, git, write, commit, check };
}

void test("reads the advertised main tip even when origin/main is stale", (t) => {
  const { git, commit, check } = fixture(t);

  git("update-ref", "refs/remotes/origin/main", "main");
  git("branch", "feature");
  commit("upstream", "other");
  git("switch", "-q", "feature");
  commit("local", "shared");

  assert.match(check(0), /1 behind: stale but clean/);
  assert.match(check(0, "--base", "origin/main"), /Base snapshot .*0 behind: current, clean/);
  assert.equal(git("rev-parse", "origin/main"), git("rev-parse", "main^"));
});

void test("only the exact main ref counts even when ls-remote matches a suffix first", (t) => {
  const { git, commit, check } = fixture(t);

  git("branch", "a/refs/heads/main");
  git("branch", "feature");
  commit("upstream", "shared");
  git("switch", "-q", "feature");
  commit("local", "shared");

  assert.match(check(1), /1 behind: conflicting\n  "shared"/);
  git("branch", "-m", "main", "renamed");
  assert.match(check(2), /Unknown: .*origin\/main/);
});

void test("a missing remote tip stays unknown without fetching or falling back to a cached ref", (t) => {
  const { git, check } = fixture(t);
  const upstream = fixture(t);
  const tip = upstream.commit("new upstream tip", "new");

  git("remote", "set-url", "origin", upstream.cwd);
  git("update-ref", "refs/remotes/origin/main", "main");

  const before = git("cat-file", "--batch-check", "--batch-all-objects");
  const output = check(2);

  assert.match(output, /Unknown: Cannot resolve/);
  assert.ok(output.includes(tip));
  assert.equal(git("cat-file", "--batch-check", "--batch-all-objects"), before);
  assert.equal(git("rev-parse", "origin/main"), git("rev-parse", "main"));

  git("config", "remote.origin.promisor", "true");
  assert.match(check(2, "--base", tip), /Unknown:/);
  git("config", "--unset", "remote.origin.promisor");
  assert.equal(git("cat-file", "--batch-check", "--batch-all-objects"), before);
});

void test("#725 conflicts with queued #726 in Pay and both catalogs without changing the checkout", (t) => {
  const { cwd, git, write, commit, check } = fixture(t);

  const files = [
    "packages/pwa/src/routes/party_.$partyId.pay/route.tsx",
    "packages/pwa/locale/en/messages.po",
    "packages/pwa/locale/es/messages.po",
  ];

  git("switch", "-qc", "payments");
  const payments = commit("calculator", ...files);

  git("switch", "-qc", "guards", "main");
  commit("guards", ...files);
  write("shared", "staged");
  git("add", "shared");
  write("shared", "unstaged");
  write("untracked", "keep");

  function snapshot() {
    return {
      refs: git("show-ref", "--head"),
      objects: git("cat-file", "--batch-check", "--batch-all-objects"),
      index: readFileSync(join(cwd, ".git/index")),
      edits: git("diff"),
      untracked: readFileSync(join(cwd, "untracked")),
    };
  }

  const before = snapshot();
  const output = check(1, "--before", payments);

  assert.match(output, /origin\/main .*current, clean/);
  assert.match(output, /After squash .*conflicting/);

  for (const file of files) {
    assert.ok(output.includes(JSON.stringify(file)));
  }

  assert.deepEqual(snapshot(), before);
});

void test("#724 contains #723 but conflicts after its squash, both forecast and already landed", (t) => {
  const { git, commit, check } = fixture(t);
  const file = "packages/pwa/src/lib/appWorker/balanceSync.test.ts";

  git("switch", "-qc", "parent");
  commit("preserve balances", file);
  git("switch", "-qc", "worker");
  const worker = commit("cover delayed delivery", file);

  assert.match(
    check(1, "--before", "parent"),
    /Predecessor .*current, clean\nAfter squash .*conflicting/,
  );
  git("switch", "-q", "main");
  git("merge", "--squash", "parent");
  git("commit", "-qm", "landed parent");

  const output = check(1, "--head", worker);

  assert.match(output, /1 behind: conflicting/);
  assert.ok(output.includes(file));
});

void test("checks successive squashes in order and stops when the predecessors conflict", (t) => {
  const { git, commit, check } = fixture(t);

  git("switch", "-qc", "first");
  commit("a", "shared");
  git("switch", "-qc", "second", "main");
  commit("b", "shared");
  git("switch", "-q", "main");

  const output = check(1, "--before", "first", "--before", "second", "--before", "unreachable");

  assert.match(output, /After squash .*clean/);
  assert.match(output, /Applying .*conflicting\n  "shared"\nUnknown/);
  assert.doesNotMatch(output, /unreachable/);
});

void test("reports a changed stack parent even if squashing it would hide the conflict", (t) => {
  const { git, commit, check } = fixture(t);

  git("switch", "-qc", "parent");
  commit("parent change", "shared");
  git("branch", "child");
  commit("initial", "shared");
  git("switch", "-q", "child");
  commit("child change", "shared");

  const output = check(1, "--before", "parent");

  assert.match(output, /Predecessor "parent" .*1 behind: conflicting\n  "shared"/);
  assert.match(output, /After squash .*clean/);
});

void test("unknown for missing refs, unreachable origin, unrelated or shallow history", (t) => {
  const { git, write, commit, check } = fixture(t);

  assert.match(check(2, "--before", "missing"), /Unknown: .*missing/);
  assert.match(check(2, "--base", "--help"), /Unknown:/);
  git("remote", "remove", "origin");
  assert.match(check(2), /Unknown:/);
  git("switch", "--orphan", "other", "-q");
  commit("unrelated", "new");
  assert.match(check(2, "--base", "main"), /Unknown:/);
  write(".git/shallow", git("rev-parse", "HEAD"));
  assert.match(check(2, "--base", "HEAD"), /Unknown: Shallow/);
});
