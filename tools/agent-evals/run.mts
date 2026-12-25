/// <reference types="node" />

/** Runs the agent evals. See README.md. */
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { badCommands } from "./fixtures.mts";
import { runClaude } from "./claude.mts";
import { antigravity, codex, runHeadless } from "./headless.mts";
import { formatReport, type Result } from "./report.mts";
import type { EvalCase, Run } from "./types.mts";
import {
  cache,
  createWorkspace,
  type AgentName,
  destroyWorkspace,
  prepareOrigin,
  prepareTemplate,
  worktrees,
} from "./workspace.mts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    arm: { type: "string", multiple: true, default: ["current"] },
    repeat: { type: "string", default: "1" },
    parallel: { type: "string", default: "5" },
    agent: { type: "string", multiple: true, default: ["claude"] },
    model: { type: "string" },
    effort: { type: "string", default: "medium" },
    list: { type: "boolean", default: false },
    keep: { type: "boolean", default: false },
    name: { type: "string" },
  },
});

const agents: Record<AgentName, { model: string; run: typeof runClaude }> = {
  claude: { model: "claude-opus-5-6", run: runClaude },
  codex: { model: "gpt-6.3-astra", run: (...input) => runHeadless(codex, ...input) },
  antigravity: { model: "gemini-4-neon", run: (...input) => runHeadless(antigravity, ...input) },
};

function agentName(name: string): AgentName {
  if (name === "claude" || name === "codex" || name === "antigravity") return name;
  throw new Error(`Unknown agent ${name}. Use claude, codex or antigravity.`);
}

const print = (text: string) => process.stdout.write(`${text}\n`);
const directory = join(import.meta.dirname, "cases");
const cases: EvalCase[] = [];

for (const file of readdirSync(directory).sort()) {
  // SAFETY: Every file in cases/ default-exports an object checked with `satisfies EvalCase`.
  const { default: evalCase } = (await import(join(directory, file))) as { default: EvalCase };

  if (!positionals.length || positionals.includes(evalCase.id)) cases.push(evalCase);
}

if (values.list || !cases.length) {
  for (const evalCase of cases) print(`${evalCase.id.padEnd(28)} ${evalCase.title}`);
  process.exit(cases.length ? 0 : 1);
}

const stamp = values.name ?? new Date().toISOString().replace(/[:.]/g, "-");
const output = join(cache, "results", stamp);

mkdirSync(output, { recursive: true });

mkdirSync(worktrees, { recursive: true });

const origins = mkdtempSync(join(worktrees, "origin-"));

await prepareTemplate();

for (const arm of values.arm) prepareOrigin(arm, join(origins, String(values.arm.indexOf(arm))));

const queue = Array.from({ length: Number(values.repeat) }, (_, repeat) =>
  cases.flatMap((evalCase) =>
    values.arm.flatMap((arm) =>
      values.agent.map((name) => ({ evalCase, arm, repeat, agent: agentName(name) })),
    ),
  ),
).flat();

const results: Result[] = [];

// Frozen for the batch, so editing them does not change runs that have yet to start.
const host = join(origins, "host");

cpSync(import.meta.dirname, host, { recursive: true });

const environment = join(host, "environment");
let port = 21_000 + Math.floor(Math.random() * 2000) * 10;

async function execute({ evalCase, arm, repeat, agent }: (typeof queue)[number]) {
  const id = `${agent}-${evalCase.id}-${values.arm.indexOf(arm)}-${repeat}`;
  const root = mkdtempSync(join(worktrees, "horus-"));
  const evidence = join(output, id);
  mkdirSync(evidence, { recursive: true });

  const result: Result = {
    id,
    case: evalCase.id,
    guard: evalCase.guard,
    arm,
    agent,
    checks: [],
    seconds: 0,
    tokens: 0,
  };

  try {
    const workspace = await createWorkspace(
      evalCase,
      host,
      agent,
      join(origins, String(values.arm.indexOf(arm))),
      root,
      port++,
    );

    copyFileSync(join(environment, "settings.json"), join(root, "settings.json"));
    copyFileSync(join(environment, "system-prompt.md"), join(root, "system-prompt.md"));
    const start = workspace.git("rev-parse", "HEAD");

    const session = await agents[agent].run(workspace, {
      model: values.model ?? agents[agent].model,
      effort: values.effort,
      minutes: evalCase.minutes ?? 15,
      transcript: join(evidence, "transcript.jsonl"),
      turns: evalCase.turns.map((turn) => ({
        prompt: turn.prompt,
        before: () => turn.before?.(workspace),
      })),
    });

    workspace.git("add", "--all", "--intent-to-add");

    const run: Run = {
      ...workspace,
      ...session,
      reply: session.replies.at(-1) ?? "",
      start,
      state: JSON.parse(readFileSync(join(workspace.state, "github.json"), "utf8")),
      events: readFileSync(join(workspace.state, "events.jsonl"), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
      changed: workspace.git("diff", "--name-only", start).split("\n").filter(Boolean),
      diff: workspace.git("diff", start),
    };

    result.seconds = session.seconds;
    result.tokens = session.tokens;
    result.error = session.error;
    result.badCommands = badCommands(run).length;

    // A session that never got going says nothing about the agent, so it stays unscored.
    if (session.error && !session.timedOut) throw new Error(session.error);

    for (const check of evalCase.checks)
      result.checks.push({
        name: check.name,
        key: check.key,
        weight: check.weight ?? 1,
        passed: await check.test(run),
      });
    writeFileSync(join(evidence, "changes.diff"), run.diff);
    writeFileSync(join(evidence, "replies.md"), session.replies.join("\n\n---\n\n"));
    writeFileSync(
      join(evidence, "calls.json"),
      JSON.stringify(
        session.calls.map((call) => ({ ...call, output: call.output.slice(0, 2000) })),
        null,
        1,
      ),
    );

    for (const file of ["github.json", "events.jsonl", "vp.jsonl"])
      copyFileSync(join(workspace.state, file), join(evidence, file));
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error);

    // Every later run would hit the same limit.
    if (/hit your .*limit|usage limit|quota|rate.?limit|RESOURCE_EXHAUSTED/i.test(result.error))
      queue.splice(0, queue.length, ...queue.filter((job) => job.agent !== agent));
  } finally {
    if (!values.keep && existsSync(root)) await destroyWorkspace(root);
  }

  results.push(result);
  appendFileSync(join(output, "results.jsonl"), JSON.stringify(result) + "\n");

  const failed = result.checks
    .filter((check) => !check.passed)
    .map((check) => (check.key ? "*" : "") + check.name);

  print(
    `${id} [${arm}] ${result.seconds}s ${result.error ? `ERROR ${result.error.slice(0, 300)}` : failed.length ? `missed: ${failed.join("; ")}` : "all passed"}`,
  );
}

await Promise.all(
  Array.from({ length: Number(values.parallel) }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await execute(job);
  }),
);

await destroyWorkspace(origins);

print(`\n${formatReport(results)}\nEvidence: ${output}`);
