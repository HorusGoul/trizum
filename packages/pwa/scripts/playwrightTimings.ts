import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestResult,
} from "@playwright/test/reporter";
import { writeFile } from "node:fs/promises";

export function testTiming(title: string, results: Pick<TestResult, "duration" | "retry">[]) {
  return {
    title,
    duration: results.reduce((sum, result) => sum + result.duration, 0),
    retries: results.filter((result) => result.retry > 0).length,
  };
}

export interface ShardTiming {
  shard: number;
  total: number;
  duration: number;
  tests: ReturnType<typeof testTiming>[];
}

export default class PlaywrightTimings implements Reporter {
  private shard?: FullConfig["shard"];
  private suite?: Suite;
  private timing?: ShardTiming;

  onBegin(config: FullConfig, suite: Suite) {
    this.shard = config.shard;
    this.suite = suite;
  }

  onEnd(result: FullResult) {
    if (!this.shard || !this.suite) return;
    this.timing = {
      shard: this.shard.current,
      total: this.shard.total,
      duration: result.duration,
      tests: this.suite
        .allTests()
        .filter((test) => test.results.some((attempt) => attempt.status !== "skipped"))
        .map((test) => testTiming(test.titlePath().filter(Boolean).join(" › "), test.results)),
    };
  }

  async onExit() {
    // The blob reporter recreates its output directory during onEnd.
    if (this.timing) {
      const file = new URL(`../blob-report/timings-${this.timing.shard}.json`, import.meta.url);
      await writeFile(file, JSON.stringify(this.timing));
    }
  }
}
