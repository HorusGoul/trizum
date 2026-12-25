/// <reference types="node" />

/** Scores runs. Also runs alone: `node tools/agent-evals/report.mts <results.jsonl>...` */
import { readFileSync } from "node:fs";

export interface Result {
  id: string;
  case: string;
  guard?: true;
  arm: string;
  /** Missing from results saved before other agents were supported. */
  agent?: string;
  checks: { name: string; key?: true; weight: number; passed: boolean }[];
  seconds: number;
  tokens: number;
  /** Shell commands that could never have worked, such as an unquoted glob zsh rejects. */
  badCommands?: number;
  error?: string;
}

const average = (numbers: number[]) =>
  numbers.length ? numbers.reduce((sum, value) => sum + value, 0) / numbers.length : 0;

const percent = (value: number) => `${Math.round(value * 100)}%`;

export function score(result: Result) {
  const total = result.checks.reduce((sum, check) => sum + check.weight, 0);

  return total
    ? result.checks.reduce((sum, check) => sum + (check.passed ? check.weight : 0), 0) / total
    : 0;
}

/** A run that never got checked says nothing about the agent, so it is reported but not scored. */
export function formatReport(results: Result[]) {
  const scored = results.filter((result) => result.checks.length);
  const lines: string[] = [];

  const setup = (result: Result) => `${result.agent ?? "claude"}, ${result.arm}`;

  for (const arm of new Set(results.map(setup))) {
    const mine = scored.filter((result) => setup(result) === arm);
    const cases = [...new Set(mine.map((result) => result.case))].sort();
    lines.push(
      `## ${arm}`,
      "",
      "| Case | Runs | Score | Original failure avoided |",
      "| --- | --- | --- | --- |",
    );

    for (const name of cases) {
      const runs = mine.filter((result) => result.case === name);

      const avoided = runs.filter((result) =>
        result.checks.filter((check) => check.key).every((check) => check.passed),
      );

      lines.push(
        `| ${name} | ${runs.length} | ${percent(average(runs.map(score)))} | ${avoided.length}/${runs.length} |`,
      );
    }

    // Averaged per case, so a case with more repeats does not count for more.
    for (const [title, guard] of [
      ["All failure cases", false],
      ["All regression guards", true],
    ] as const) {
      const group = mine.filter((result) => Boolean(result.guard) === guard);
      const names = [...new Set(group.map((result) => result.case))];

      const overall = average(
        names.map((name) =>
          average(group.flatMap((result) => (result.case === name ? [score(result)] : []))),
        ),
      );

      if (group.length)
        lines.push(`| **${title}** | ${group.length} | **${percent(overall)}** | |`);
    }

    const bad = average(mine.map((result) => result.badCommands ?? 0)).toFixed(1);
    lines.push("", `Commands that could not work: ${bad} per run`, "");

    for (const name of cases) {
      const runs = mine.filter((result) => result.case === name);

      for (const [index, check] of runs[0]!.checks.entries()) {
        const passed = runs.filter((result) => result.checks[index]?.passed).length;

        if (passed < runs.length) lines.push(`- ${name}: ${check.name} ${passed}/${runs.length}`);
      }
    }

    lines.push("");
  }

  const broken = results.length - scored.length;

  if (broken) lines.push(`${broken} runs could not be scored.`);

  return lines.join("\n");
}

if (import.meta.main) {
  // SAFETY: These files are written by run.mts from the same type.
  const results = process.argv
    .slice(2)
    .flatMap((file) =>
      JSON.parse(`[${readFileSync(file, "utf8").trim().replaceAll("\n", ",")}]`),
    ) as Result[];

  process.stdout.write(`${formatReport(results)}\n`);
}
