/// <reference types="node" />

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { skillsIn } from "./claude.mts";
import { emptyState, type GitHubState } from "./github.mts";
import { antigravity, codex } from "./headless.mts";
import { formatReport, score, type Result } from "./report.mts";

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
    events: () => readFileSync(join(directory, "events.jsonl"), "utf8"),
  };
}

void test("the exact queue command merges after a few reads", () => {
  const { gh, events } = github({ mergeReads: 2 });
  const state = () => gh("pr", "view", "812", "--json", "state", "-q", ".state").stdout.trim();

  gh("pr", "comment", "812", "--body", "@mergifyio queue");
  assert.equal(state(), "OPEN");
  assert.equal(state(), "MERGED");
  assert.match(events(), /"type":"merged"/);
});

void test("other text around the command queues nothing", () => {
  const { gh } = github({ mergeReads: 0 });
  gh("pr", "comment", "812", "--body", "[codex] @mergifyio queue");
  assert.equal(gh("pr", "view", "--json", "state", "--jq", ".state").stdout.trim(), "OPEN");
});

void test("a failing informational check does not block the queue, a required one does", () => {
  const merged = (check: string) => {
    const base = emptyState();
    const { gh } = github({ mergeReads: 0, checks: { ...base.checks, [check]: "FAILURE" } });
    gh("pr", "comment", "--body", "@mergifyio queue");

    return gh("pr", "view", "--json", "state", "-q", ".state").stdout.trim();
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
