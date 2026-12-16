import { breakdown, overview } from "./overview";
import { expect, test } from "vite-plus/test";
import { comparisons, maxRequests, forEachCase } from "./matrix";
import { datasetSchema } from "./dataset";
import { scan } from "./run";
import { simulation } from "./simulation";
import { cloudflare } from "./transport";
import fixtures from "../fixtures/synthetic.json";

test("the public comparison caps verified and unverified calls by mode", () => {
  const suggestions = comparisons(false, false);
  const items = comparisons(true, false);
  expect(suggestions).toHaveLength(7);
  expect(items).toHaveLength(5);
  expect(items.every((p) => !p.includes("text"))).toBe(true);
  expect(maxRequests(suggestions, 50) + maxRequests(items, 50)).toBe(1050);
  expect(maxRequests(suggestions, 250) + maxRequests(items, 100)).toBe(3900);
  expect(maxRequests(["native", "native+clef-2", "hybrid+clef-2"], 1)).toBe(3);
  expect(comparisons(true, true)).toEqual(items);
});

test("bounded concurrency assigns each sample and index exactly once", async () => {
  const entries = Array.from({ length: 11 }, (_, i) => i + 5);
  const seen: number[] = [];
  let count = 0;
  let peak = 0;
  await forEachCase(entries, 3, async (sample, index) => {
    expect(entries[index]).toBe(sample);
    peak = Math.max(peak, ++count);
    await Promise.resolve();
    seen.push(sample);
    count--;
  });
  expect(peak).toBe(3);
  expect(seen.sort((a, b) => a - b)).toEqual(entries);
});

test("cloud text experiments send printed text fields to Flash then optionally Clef 2", async () => {
  const sample = datasetSchema.parse(fixtures)[0];
  const canned = simulation(sample.id, false);
  const data = { sample, image: "image", live: true, items: false, round: 1 };

  for (const pipeline of ["clairic-flash-text", "clairic-flash-text+clef-2"] as const) {
    const inputs: unknown[] = [];

    const { row } = await scan({
      ...data,
      pipeline,
      transport: async (model, input, signal) => {
        inputs.push(input);
        const answer = await canned(model, input, signal);

        return Object.assign({}, answer, { usage: { input_tokens: 1000 } });
      },
    });

    expect(inputs[0]).toMatchObject({
      fields: { merchant: { type: "text" }, total: { type: "text" } },
    });
    expect(row.score?.money).toBe("correct");
    expect(row.calls).toEqual(
      pipeline.includes("+")
        ? ["@cf/cloudflare/clairic-flash", "@cf/cloudflare/clef-2"]
        : ["@cf/cloudflare/clairic-flash"],
    );
    expect(row.knownUsd).toBeCloseTo(pipeline.includes("+") ? 0.00034 : 0.0001, 8);
  }

  const { row } = await scan({
    ...data,
    pipeline: "clairic-flash-text+clef-2",
    transport: cloudflare(
      "b".repeat(32),
      "sensitive",
      async () => new Response("sensitive", { status: 429 }),
    ),
  });

  expect(row.failure).toBe("HTTP 429");
  expect(row.calls).toHaveLength(1);
  expect(JSON.stringify(row)).not.toContain("sensitive");
});

test("overview keeps sources separate, counts failures and checks paired cases", async () => {
  const sample = datasetSchema.parse(fixtures)[0];

  const { row } = await scan({
    sample,
    image: "image",
    live: true,
    items: false,
    round: 1,
    pipeline: "clairic-flash-text",
    transport: simulation(sample.id, false),
  });

  const run = {
    version: 1 as const,
    created: "now",
    revision: "test",
    digest: "one",
    rates: {},
    live: true,
    items: false,
    rows: [
      { ...row, id: "one", tags: ["pt"], ms: 1800 },
      { ...row, id: "two", tags: ["cord"], score: null, ms: 4010, status: "timeout" as const },
      { ...row, id: "three", tags: ["multilingual"], ms: 3000 },
    ],
  };

  const sections = breakdown([run]);
  expect(sections[0].stats[0]).toMatchObject({
    scans: 2,
    fastCorrect: 1,
    errors: 1,
    total: { labeled: 2, correct: 1 },
  });
  expect(sections.at(-1)?.stats[0]).toMatchObject({ scans: 1, fastCorrect: 0 });
  expect(overview(sections)).not.toContain("Cafe Mirador");

  const other = {
    ...run,
    rows: run.rows.map((r) => ({
      ...r,
      pipeline: "other",
      status: "ok" as const,
      score: row.score,
    })),
  };

  const matched = breakdown([run, other]);
  expect(matched[0].stats.map((entry) => entry.scans)).toEqual([2, 2]);
  expect(matched[1].name).toContain("all pipelines completed");
  expect(matched[1].stats.map((entry) => entry.scans)).toEqual([1, 1]);
  expect(matched[1].stats.every((entry) => entry.errors === 0)).toBe(true);
  expect(() => breakdown([run, run])).toThrow("same receipt IDs");
  expect(() =>
    breakdown([run, { ...run, rows: [{ ...run.rows[0], pipeline: "second" }] }]),
  ).toThrow("same receipt IDs");
  expect(() => breakdown([{ ...run, live: false }])).toThrow("simulations");
});

test("the optional grouping experiment only changes Gemma's system prompt", async () => {
  const sample = datasetSchema.parse(fixtures)[0];
  const canned = simulation(sample.id, false);
  const requests: unknown[] = [];

  for (const pipeline of ["gemma+clef-2", "gemma-grouping+clef-2"] as const) {
    await scan({
      sample,
      image: "image",
      live: true,
      items: false,
      round: 1,
      pipeline,
      transport: async (model, input, signal) => {
        requests.push(input);

        return canned(model, input, signal);
      },
    });
  }

  expect(JSON.stringify(requests[0])).not.toContain("47.500");
  expect(JSON.stringify(requests[2])).toContain("47.500");
  expect(requests[3]).toEqual(requests[1]);
  expect(comparisons(false, false)).not.toContain("gemma-grouping+clef-2");
});
