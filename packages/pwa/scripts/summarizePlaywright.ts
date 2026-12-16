import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { ShardTiming } from "./playwrightTimings.ts";

function seconds(ms: number) {
  return `${(ms / 1000).toFixed(1)}s`;
}

export function summarizePlaywright(shards: ShardTiming[]) {
  const lines = ["## Playwright timings", ""];

  if (!shards.length) return [...lines, "No shard timings available."].join("\n");

  lines.push("| Shard | Wall time | Tests run | Retries |", "| --- | ---: | ---: | ---: |");

  for (const { shard, total, duration, tests } of shards) {
    const retries = tests.reduce((sum, test) => sum + test.retries, 0);
    lines.push(`| ${shard}/${total} | ${seconds(duration)} | ${tests.length} | ${retries} |`);
  }

  const durations = shards.map((shard) => shard.duration);
  lines.push("");

  if (shards.length === shards[0].total) {
    lines.push(
      `Slowest minus fastest shard: ${seconds(Math.max(...durations) - Math.min(...durations))}.`,
    );
  } else {
    lines.push("Partial timings. Shard spread unavailable.");
  }

  const slowest = shards
    .flatMap(({ shard, tests }) => tests.map((test) => ({ ...test, shard })))
    .sort((a, b) => b.duration - a.duration)
    .slice(0, 10);

  if (slowest.length) {
    lines.push(
      "",
      "### Slowest tests including retries",
      "",
      "| Shard | Time | Retries | Test |",
      "| --- | ---: | ---: | --- |",
    );

    for (const { shard, duration, retries, title } of slowest) {
      const label = title.replace(/\s+/g, " ").replaceAll("`", "'").replaceAll("|", "\\|");
      lines.push(`| ${shard} | ${seconds(duration)} | ${retries} | \`${label}\` |`);
    }
  }

  return lines.join("\n");
}

if (import.meta.main) {
  const dir = "all-blob-reports";

  const shards = readdirSync(dir)
    .filter((file) => /^timings-\d+\.json$/.test(file))
    .sort()
    .map((file): ShardTiming => JSON.parse(readFileSync(join(dir, file), "utf8")));

  process.stdout.write(`${summarizePlaywright(shards)}\n`);
}
