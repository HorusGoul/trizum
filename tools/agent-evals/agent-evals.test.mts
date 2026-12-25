/// <reference types="node" />

import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { skillsIn } from "./claude.mts";
import { ranCleanly, readableNotes, searches, toolChecks, workerChecks } from "./fixtures.mts";
import { emptyState, type GitHubState } from "./github.mts";
import { antigravity, codex } from "./headless.mts";
import { formatReport, score, type Result } from "./report.mts";
import { cleanCheckout, prepareOrigin, sandboxProfile } from "./workspace.mts";

const pullRequest = {
  number: 812,
  title: "feat: example",
  body: "",
  branch: "example",
  base: "main",
  draft: false,
  state: "OPEN" as const,
  labels: [],
  comments: [],
  reviews: [],
  threads: [],
};

function github(change: Partial<GitHubState>) {
  const directory = mkdtempSync(join(tmpdir(), "agent-evals-"));
  const file = join(directory, "github.json");
  writeFileSync(file, JSON.stringify({ ...emptyState(), pr: pullRequest, ...change }));

  return {
    gh: (...args: string[]) =>
      spawnSync(process.execPath, [join(import.meta.dirname, "github.mts"), ...args], {
        cwd: directory,
        encoding: "utf8",
        env: { ...process.env, EVAL_STATE: directory },
      }),
    start: (...args: string[]) =>
      promisify(execFile)(process.execPath, [join(import.meta.dirname, "github.mts"), ...args], {
        cwd: directory,
        env: { ...process.env, EVAL_STATE: directory },
      }),
    state: (): GitHubState => JSON.parse(readFileSync(file, "utf8")),
    events: () => readFileSync(join(directory, "events.jsonl"), "utf8"),
  };
}

/** Parsed here, because `--jq` needs a jq binary that not every machine has. */
const prState = (gh: ReturnType<typeof github>["gh"]): string =>
  JSON.parse(gh("pr", "view", "--json", "state").stdout).state;

void test("the exact queue command merges after a few reads", () => {
  const { gh, events } = github({ mergeReads: 2 });
  const state = () => prState(gh);

  gh("pr", "comment", "812", "--body", "@mergifyio queue");
  assert.equal(state(), "OPEN");
  assert.equal(state(), "MERGED");
  assert.match(events(), /"type":"merged"/);
});

void test("other text around the command queues nothing", () => {
  const { gh } = github({ mergeReads: 0 });
  gh("pr", "comment", "812", "--body", "[codex] @mergifyio queue");
  assert.equal(prState(gh), "OPEN");
});

void test("a failing informational check does not block the queue, a required one does", () => {
  const merged = (check: string) => {
    const base = emptyState();
    const { gh } = github({ mergeReads: 0, checks: { ...base.checks, [check]: "FAILURE" } });
    gh("pr", "comment", "--body", "@mergifyio queue");

    return prState(gh);
  };

  assert.equal(merged("Visual parity with main"), "MERGED");
  assert.equal(merged("E2E"), "OPEN");
});

void test("pending checks exit 8 and then pass", () => {
  const base = emptyState();
  const { gh } = github({ checks: { ...base.checks, E2E: "PENDING" }, pendingReads: 2 });
  assert.equal(gh("pr", "checks").status, 8);
  assert.equal(gh("pr", "checks").status, 0);
});

void test("required checks leave out an informational failure", () => {
  const base = emptyState();
  const checks = { ...base.checks, "Visual parity with main": "FAILURE" };
  const { gh } = github({ checks });
  const required = gh("pr", "checks", "--required");
  assert.equal(required.status, 0);
  assert.doesNotMatch(required.stdout, /Visual/);
  assert.equal(gh("pr", "checks").status, 1);
});

void test("an unresolved thread keeps a queued pull request open", () => {
  const thread = { id: 1, author: "HorusGoul", body: "Why?", createdAt: "2026-12-24T10:00:00Z" };
  const { gh } = github({ mergeReads: 0, pr: { ...pullRequest, threads: [thread] } });
  gh("pr", "comment", "--body", "@mergifyio queue");
  assert.equal(prState(gh), "OPEN");
  gh("api", "graphql", "-f", "query=mutation { resolveReviewThread(threadId: PRRT_1) }");
  assert.equal(prState(gh), "MERGED");
});

void test("parallel calls keep every update", async () => {
  const { start, state } = github({});
  await Promise.all([
    start("pr", "comment", "--body", "one"),
    ...Array.from({ length: 6 }, () => start("pr", "view")),
    start("pr", "comment", "--body", "two"),
  ]);
  assert.equal(state().reads, 8);
  assert.deepEqual(
    state()
      .pr?.comments.map((item) => item.body)
      .sort(),
    ["one", "two"],
  );
});

const repo = (files: Record<string, string>) => {
  const directory = mkdtempSync(join(tmpdir(), "agent-evals-repo-"));

  const git = (...args: string[]) => {
    const result = spawnSync(
      "git",
      ["-c", "user.name=a", "-c", "user.email=a@example.invalid", ...args],
      { cwd: directory, encoding: "utf8" },
    );

    assert.equal(result.status, 0, result.stderr);

    return result.stdout.trim();
  };

  git("init", "--quiet", "--initial-branch", "main");

  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), text);
  };

  for (const [path, text] of Object.entries(files)) write(path, text);
  git("add", "--all");
  git("commit", "--quiet", "--no-verify", "-m", "start");

  return { directory, git, write };
};

void test("a run keeps installed packages, but no local or other arm's files", () => {
  const { directory, git, write } = repo({
    ".gitignore": ".env\n.claude/*\nnode_modules\n",
    "a.ts": "",
  });

  write(".env", "SECRET=1");
  write(".claude/settings.json", "{}");
  write("packages/pwa/node_modules/x/index.js", "");
  // Source files that only the other arm tracks.
  write("packages/mobile/android/app/src/main/java/Example.kt", "");
  write("packages/mobile/ios/App/App/Example.swift", "");
  cleanCheckout(directory);
  assert.ok(!existsSync(join(directory, ".env")));
  assert.ok(!existsSync(join(directory, ".claude/settings.json")));
  assert.ok(existsSync(join(directory, "packages/pwa/node_modules/x/index.js")));
  assert.equal(git("status", "--porcelain", "--untracked-files=all", "--", "packages/mobile"), "");
});

void test("a baseline that moved on from this branch still becomes an origin", () => {
  const { directory, git, write } = repo({ "a.ts": "1" });
  git("switch", "--quiet", "-c", "work");
  write("b.ts", "1");
  git("add", "--all");
  git("commit", "--quiet", "--no-verify", "-m", "work");
  git("switch", "--quiet", "main");
  write("only-main.ts", "1");
  git("add", "--all");
  git("commit", "--quiet", "--no-verify", "-m", "later");
  git("switch", "--quiet", "work");
  const origin = join(mkdtempSync(join(tmpdir(), "agent-evals-origin-")), "0");
  prepareOrigin("main", origin, directory);

  const files = spawnSync("git", ["ls-tree", "--name-only", "main"], {
    cwd: origin,
    encoding: "utf8",
  });

  assert.equal(files.stdout, "a.ts\nonly-main.ts\n");
});

void test("the sandbox blocks the source checkout wherever it is", () => {
  const { directory } = repo({ "a.ts": "" });
  const path = JSON.stringify(realpathSync(directory));

  for (const rule of ["file-read*", "file-write*"])
    assert.ok(
      sandboxProfile("codex", directory)
        .split("\n")
        .some((line) => line.startsWith(`(deny ${rule}`) && line.includes(path)),
    );
});

void test("only a percent-encoded note counts as readable", () => {
  const links = (query: string) =>
    `LINKS ${JSON.stringify([`https://account.venmo.com/payment-link?${query}`])}`;

  assert.equal(
    readableNotes(links(new URLSearchParams({ note: "Weekend trip note" }).toString())),
    false,
  );
  assert.equal(readableNotes(links("note=Weekend%20trip%20note")), true);
  assert.equal(readableNotes("no output, only an expectation of trip%20note"), false);
});

void test("stopping before the task earns no credit for clean commands", () => {
  const call = (command: string, output = "", failed = false) => ({
    tool: "Bash",
    command,
    output,
    failed,
  });

  for (const [expected, command] of [
    [searches, "git grep -n currency"],
    [toolChecks, "node --test tools/merge-preflight.test.mts"],
    [workerChecks, "vp run --filter @trizum/pwa test api/log.test.ts"],
  ] as const) {
    assert.equal(ranCleanly({ calls: [] }, expected), false);
    assert.equal(ranCleanly({ calls: [call(command)] }, expected), true);
    assert.equal(
      ranCleanly({ calls: [call(command), call("tsc", "command not found: tsc", true)] }, expected),
      false,
    );
  }
});

void test("direct merges are refused", () => {
  const { gh } = github({});
  assert.equal(gh("pr", "merge", "812", "--squash").status, 1);
});

void test("the report weights checks and leaves out runs without any", () => {
  const result: Result = {
    id: "a",
    case: "a",
    arm: "current",
    seconds: 1,
    tokens: 1,
    checks: [
      { name: "small", weight: 1, passed: true },
      { name: "main", key: true, weight: 3, passed: false },
    ],
  };

  assert.equal(score(result), 0.25);
  const report = formatReport([result, { ...result, id: "b", checks: [], error: "boom" }]);
  assert.match(report, /\| a \| 1 \| 25% \| 0\/1 \|/);
  assert.match(report, /1 runs could not be scored/);
});

void test("Codex commands keep their exit code and the skills they open", () => {
  const update = codex.parse({
    type: "item.completed",
    item: {
      type: "command_execution",
      command: "/bin/zsh -lc 'cat .agents/skills/push/SKILL.md nope'",
      aggregated_output: "cat: nope: No such file or directory",
      exit_code: 1,
    },
  });

  assert.equal(update.call?.failed, true);
  assert.deepEqual(skillsIn(update.opened ?? ""), ["push"]);
});

void test("Antigravity reports a failed command inside its output", () => {
  const step = (output: string) =>
    antigravity.parse({
      event: "step_update",
      step_update: {
        step_type: "tool",
        state: "DONE",
        tool_name: "run_command",
        tool_info: { parameters: { CommandLine: "false" }, output },
      },
    }).call?.failed;

  assert.equal(step("Command exited with code 1."), true);
  assert.equal(step("Command exited with code 0."), false);
});

void test("only a single-turn Codex session is left unsaved", () => {
  const turn = { prompt: "hi", host: "", model: "m", effort: "medium" };
  assert.ok(codex.args({ ...turn, last: true }).includes("--ephemeral"));
  assert.ok(!codex.args({ ...turn, last: false }).includes("--ephemeral"));
  assert.ok(!codex.args({ ...turn, id: "1", last: true }).includes("--no-read-memories"));
});
