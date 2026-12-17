/// <reference types="node" />

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { syncStack } from "./sync.mts";

function stack(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "trizum-stack-"));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));

  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();

  function save(file: string, content: string) {
    writeFileSync(join(cwd, file), content);
    git("add", file);
    git("commit", "-m", content);
  }

  git("init", "--initial-branch=main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("config", "commit.gpgsign", "false");
  save("ci", "base");
  git("switch", "-c", "parent");
  save("ci", "401");
  git("switch", "-c", "upper");
  save("ci", "401 and 429");
  git("switch", "main");
  save("other", "unrelated");
  save("ci", "401");
  git("tag", "landed");
  git("update-ref", "refs/remotes/origin/main", "main");
  git("switch", "upper");

  return { cwd, git, save };
}

void test("split squash preview and staged merge preserve both the fix and independent main edits", (t) => {
  const { cwd, git } = stack(t);
  const head = git("rev-parse", "HEAD");
  assert.throws(() => git("merge-tree", "--write-tree", "HEAD", "main"));
  const preview = syncStack(cwd, "parent", "landed");
  assert.equal(git("status", "--porcelain"), "");
  assert.throws(() => git("rev-parse", "--verify", "MERGE_HEAD"));
  const result = syncStack(cwd, "parent", "landed", true);
  assert.equal(result.expected, preview.expected);
  assert.equal(git("write-tree"), result.expected);
  assert.equal(git("rev-parse", "HEAD"), head);
  assert.equal(git("rev-parse", "MERGE_HEAD"), git("rev-parse", "main"));
  assert.equal(readFileSync(join(cwd, "ci"), "utf8"), "401 and 429");
  assert.equal(readFileSync(join(cwd, "other"), "utf8"), "unrelated");
});

void test("real conflicts, wrong squash and local edits stop before changing the index", (t) => {
  const { cwd, git, save } = stack(t);
  assert.throws(() => syncStack(cwd, "parent", "landed^", true), /does not reproduce/);
  git("switch", "main");
  save("ci", "different fix");
  git("update-ref", "refs/remotes/origin/main", "main");
  git("switch", "upper");
  assert.throws(() => syncStack(cwd, "parent", "landed", true));
  assert.equal(git("status", "--porcelain"), "");
  writeFileSync(join(cwd, "ci"), "unsaved");
  assert.throws(() => syncStack(cwd, "parent", "landed", true), /clean/);
  assert.equal(readFileSync(join(cwd, "ci"), "utf8"), "unsaved");
});
