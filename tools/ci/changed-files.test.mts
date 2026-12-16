/// <reference types="node" />

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const moduleUrl = new URL("./changed-files.mts", import.meta.url);

const script = `import { changedFiles } from ${JSON.stringify(moduleUrl)};
process.stdout.write(JSON.stringify(await changedFiles()));`;

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), "ci-diff-"));
  const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  t.after(() => rmSync(cwd, { recursive: true, force: true }));

  function git(...args: string[]) {
    return execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  }

  function commit(path: string) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), path);
    git("add", ".");
    git("commit", "-qm", path);

    return git("rev-parse", "HEAD");
  }

  function diff(
    event: string,
    payload: string,
    branch = "feature",
    sha = git("rev-parse", "HEAD"),
  ) {
    const eventPath = join(cwd, ".git", "event.json");
    writeFileSync(eventPath, payload);

    return JSON.parse(
      execFileSync(process.execPath, ["--input-type=module", "-e", script], {
        cwd,
        env: {
          ...env,
          GITHUB_EVENT_NAME: event,
          GITHUB_EVENT_PATH: eventPath,
          GITHUB_REF: `refs/heads/${branch}`,
          GITHUB_SHA: sha,
        },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
    );
  }

  git("init", "--quiet", "--initial-branch=main", "--template=");
  git("config", "user.name", "Fixture");
  git("config", "user.email", "fixture@example.invalid");
  const base = commit("initial");
  git("update-ref", "refs/remotes/origin/main", base);
  git("switch", "-qc", "feature");

  return { git, commit, diff, base, cwd, env };
}

function push(before: string) {
  return JSON.stringify({ repository: { default_branch: "main" }, before });
}

void test("keeps earlier branch changes after a follow-up push and a merge from main", (t) => {
  const { git, commit, diff } = fixture(t);
  const first = commit("packages/mobile/android/build.gradle");
  commit("README.md");
  const expected = ["README.md", "packages/mobile/android/build.gradle"];
  assert.deepEqual(diff("push", push(first)), expected);

  git("switch", "-q", "main");
  const upstream = commit("packages/mobile/ios/main.swift");
  git("update-ref", "refs/remotes/origin/main", upstream);
  git("switch", "-q", "feature");
  const before = git("rev-parse", "HEAD");
  git("merge", "-q", "--no-edit", "main");
  assert.deepEqual(diff("push", push(before)), expected);
});

void test("includes every queued change on a new or updated cumulative candidate", (t) => {
  const { commit, diff } = fixture(t);
  const first = commit("first");
  commit("second");

  for (const before of ["0".repeat(40), first]) {
    assert.deepEqual(diff("push", push(before), "mergify/merge-queue/main/pr-2"), [
      "first",
      "second",
    ]);
  }
});

void test("PR previews use the event base and checked-out PR head, even for a stack", (t) => {
  const { base, commit, diff } = fixture(t);
  const parent = commit("parent");
  const head = commit("child");
  const payload = JSON.stringify({ pull_request: { base: { sha: parent }, head: { sha: head } } });
  assert.deepEqual(diff("pull_request", payload, "preview", base), ["child"]);
  commit("wrong-checkout");
  assert.equal(diff("pull_request", payload), null);
});

void test("local and CI rerun instructions preserve the stack comparison", (t) => {
  const { cwd, env, git, commit } = fixture(t);
  const parent = commit("packages/pwa/src/components/Parent.tsx");
  git("tag", "parent;untrusted");
  const head = commit("packages/pwa/playwright.config.ts");
  const cli = fileURLToPath(new URL("./review-plan.mts", import.meta.url));

  const plan = (...args: string[]) =>
    execFileSync(process.execPath, [cli, ...args], { cwd, env, encoding: "utf8" });

  const summary = plan("--base", "parent;untrusted");
  assert.match(plan(), /active-screen\.spec/);
  assert.doesNotMatch(summary, /active-screen\.spec|untrusted/);
  assert.match(summary, /smoke\.spec/);
  const command = summary.match(/vp run review:plan --base ([a-f0-9]{40}) --run/);
  assert.ok(command);
  assert.equal(command[1], parent);
  assert.equal(plan("--base", command[1]), summary);

  const event = join(cwd, ".git", "event.json");
  const output = join(cwd, ".git", "summary");
  writeFileSync(
    event,
    JSON.stringify({ pull_request: { base: { sha: parent }, head: { sha: head } } }),
  );
  execFileSync(process.execPath, [fileURLToPath(new URL("./app-selection.mts", import.meta.url))], {
    cwd,
    env: {
      ...env,
      GITHUB_EVENT_NAME: "pull_request",
      GITHUB_EVENT_PATH: event,
      GITHUB_STEP_SUMMARY: output,
      GITHUB_OUTPUT: join(cwd, ".git", "output"),
    },
  });
  assert.equal(readFileSync(output, "utf8"), summary);
});

void test("default-branch pushes compare the entire delivered range and preserve both rename paths", (t) => {
  const { git, commit, diff } = fixture(t);
  const before = commit("packages/mobile/android/old");
  git("mv", "packages/mobile/android/old", "new\nname");
  commit("also-changed");
  assert.deepEqual(diff("push", push(before), "main"), [
    "also-changed",
    "new\nname",
    "packages/mobile/android/old",
  ]);
});

void test("empty diffs are distinct from missing history, uncertain events and scheduled coverage", (t) => {
  const { git, diff, base } = fixture(t);
  assert.deepEqual(diff("push", push(base)), []);
  assert.equal(diff("push", push("0".repeat(40)), "main"), null);
  assert.equal(diff("push", push(base), "feature", "f".repeat(40)), null);
  assert.equal(diff("push", "{}"), null);
  assert.equal(diff("pull_request", "{"), null);
  assert.equal(diff("schedule", "{}"), null);
  git("update-ref", "-d", "refs/remotes/origin/main");
  assert.equal(diff("push", push(base)), null);
});

void test("multiple merge bases cannot silently drop one side of a criss-cross merge", (t) => {
  const { git, commit, diff, base } = fixture(t);
  const left = commit("left");
  git("switch", "-q", "main");
  commit("right");
  git("branch", "right");
  git("merge", "-q", "--no-edit", left);
  git("update-ref", "refs/remotes/origin/main", "main");
  git("switch", "-q", "feature");
  git("merge", "-q", "--no-edit", "right");
  assert.equal(diff("push", push(base)), null);
});
