import { expect, test } from "vite-plus/test";
import { testTiming, type ShardTiming } from "./playwrightTimings.ts";
import { summarizePlaywright } from "./summarizePlaywright.ts";

const first: ShardTiming = {
  shard: 1,
  total: 2,
  duration: 5400,
  tests: [
    testTiming("chromium › smoke", [{ duration: 1200, retry: 0 }]),
    testTiming("webkit › expense", [
      { duration: 2000, retry: 0 },
      { duration: 1500, retry: 1 },
      { duration: 1000, retry: 2 },
    ]),
  ],
};

test("reports shard wall time independently of attempts and ranks tests by total time", () => {
  const summary = summarizePlaywright([
    first,
    {
      shard: 2,
      total: 2,
      duration: 3400,
      tests: [testTiming("webkit › smoke", [{ duration: 2800, retry: 0 }])],
    },
  ]);

  expect(summary).toContain("| 1/2 | 5.4s | 2 | 2 |");
  expect(summary).toContain("| 2/2 | 3.4s | 1 | 0 |");
  expect(summary).toContain("Slowest minus fastest shard: 2.0s");
  expect(summary).toContain(
    "| 1 | 4.5s | 2 | `webkit › expense` |\n| 2 | 2.8s | 0 | `webkit › smoke` |",
  );
});

test("shows available results without claiming a spread for missing shards", () => {
  expect(summarizePlaywright([])).toContain("No shard timings");
  const summary = summarizePlaywright([first]);
  expect(summary).toContain("Partial timings");
  expect(summary).toContain("webkit › expense");
  expect(summary).not.toContain("Slowest minus fastest");
});

test("limits the slow list and keeps test names in a single Markdown cell", () => {
  const tests = Array.from({ length: 11 }, (_, i) =>
    testTiming(`case ${i} | \n \`value\``, [{ duration: i * 1000, retry: 0 }]),
  );

  const summary = summarizePlaywright([{ ...first, tests }]);
  expect(summary).toContain("case 10 \\| 'value'");
  expect(summary).not.toContain("case 0 ");
  expect(summary).toContain("| 1/2 | 5.4s | 11 | 0 |");
});
