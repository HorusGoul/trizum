import { expect, test } from "vite-plus/test";
import { comparisons, maxRequests, supportsItems } from "./matrix";
import { scan, type Pipeline } from "./run";
import { pairedRows, summary } from "./report";
import { simulation } from "./simulation";
import { datasetSchema } from "./dataset";
import { type Transport } from "./transport";
import { visionModels } from "./visionModels";
import fixtures from "../fixtures/synthetic.json";

const sample = datasetSchema.parse(fixtures)[0];
const base = { sample, image: "data:image/jpeg;base64,ABCD", live: true, items: false, round: 1 };
const canned = simulation("cafe", false);

const models = [
  "gemma+clef-2",
  "qwen-3.8+clef-2",
  "deepseek-v4.1-flash+clef-2",
  "moondream-3.1+clef-2",
] as const;

test("matched vision candidates use the same receipt and verifier without expanding default budgets", async () => {
  expect(maxRequests([...models], 300)).toBe(2400);
  const extractions = [];
  const checks = [];

  for (const pipeline of models.slice(1)) {
    expect(comparisons(false, true)).not.toContain(pipeline);
    expect(supportsItems(pipeline)).toBe(false);
  }

  for (const pipeline of models) {
    const inputs: Parameters<Transport>[1][] = [];

    const { row } = await scan({
      ...base,
      pipeline,
      transport: async (model, input, signal) => {
        inputs.push(input);

        return canned(model, input, signal);
      },
    });

    expect(row.calls).toEqual([
      pipeline === "gemma+clef-2" ? "@cf/google/gemma-4-26b-a4b-it" : visionModels[pipeline],
      "@cf/cloudflare/clef-2",
    ]);
    expect(row.score?.money).toBe("correct");
    expect(row.beforeClef?.score.money).toBe("correct");
    const [extraction, verification] = inputs;

    extractions.push(extraction);
    checks.push(verification);
  }

  const queryInput = extractions.pop();
  expect(queryInput).toMatchObject({ image: base.image, task: "query", reasoning: false });
  expect(JSON.stringify(queryInput)).not.toContain("Cafe Mirador");
  expect(extractions).toHaveLength(3);

  for (const input of extractions) expect(input).toEqual(extractions[0]);

  for (const input of checks) expect(input).toEqual(checks[0]);
});

const moon = "moondream-3.1+clef-2";

function query(answer: string, finish = "stop"): Transport {
  return async (model, input, signal) => {
    if ("task" in input)
      return {
        result: { finish_reason: finish, answer },
        usage: { prompt_tokens: 1000, completion_tokens: 100 },
      };

    return canned(model, input, signal);
  };
}

const valid = {
  merchantName: "Cafe Mirador",
  titleSuggestions: ["Cafes"],
  currency: "€",
  currencyEvidence: "€",
  total: 7.6,
};

test("Moondream's nested reply is validated and priced using the outer usage", async () => {
  const text = "\x60\x60\x60json\n" + JSON.stringify(valid) + "\n\x60\x60\x60";
  const { row, receipt } = await scan({ ...base, pipeline: moon, transport: query(text) });
  expect(receipt).toMatchObject({
    total: "7.6",
    currency: "EUR",
    currencyEvidenceSource: "printed",
    items: [],
  });
  expect(row.beforeClef?.usd).toBeCloseTo(0.0004, 8);
  expect(JSON.stringify(row)).not.toContain("Mirador");
});

test("incomplete or invalid replies stop before verification and remain in paired denominators", async () => {
  const results = [];

  for (const transport of [
    query(JSON.stringify(valid)),
    query(JSON.stringify(valid), "length"),
    query("invalid JSON"),
    query(JSON.stringify({ ...valid, currency: "$" })),
  ]) {
    const { row } = await scan({ ...base, pipeline: moon, transport });
    results.push(row);
  }

  for (const row of results.slice(1)) {
    expect(row.status).toBe("error");
    expect(row.calls).toEqual([visionModels[moon]]);
  }

  expect(results.at(-1)?.invalidField).toBe("currency");
  const scores = summary(pairedRows(results));
  expect(scores.map((s) => s.errors)).toEqual([3, 3]);
  expect(scores.map((s) => s.calls)).toEqual([5, 4]);
  const failed = summary(pairedRows(results.slice(1)));
  expect(failed.map((s) => s.errors)).toEqual([3, 3]);
  expect(failed.map((s) => s.calls)).toEqual([3, 3]);
  expect(pairedRows(results.map((r) => ({ ...r, beforeClef: undefined })))).toHaveLength(4);
});

test("a rejected candidate stays visible only in the pre-verification scores", async () => {
  const pipeline: Pipeline = "deepseek-v4.1-flash+clef-2";

  const { row } = await scan({
    ...base,
    pipeline,
    transport: async (model, input, signal) => {
      if ("questions" in input) return simulation("poster", false)(model, input, signal);

      return canned(model, input, signal);
    },
  });

  const [verified, raw] = pairedRows([row]);
  expect(verified.score?.total).toBe("miss");
  expect(raw.score?.total).toBe("correct");
  expect(raw.ms).toBe(verified.extraction);
  expect(raw.calls).toEqual([visionModels[pipeline]]);
});

test("the Moondream currency diagnostic changes the question without changing the verifier", async () => {
  const outputs: object[] = [];

  for (const pipeline of ["moondream-3.1+clef-2", "moondream-iso+clef-2"] as const) {
    await scan({
      ...base,
      pipeline,
      transport: async (model, input, signal) => {
        outputs.push(input);

        return canned(model, input, signal);
      },
    });
  }

  expect(outputs[0]).not.toEqual(outputs[2]);
  expect(outputs[2]).toMatchObject({
    image: base.image,
    question: expect.stringContaining("three capital letters"),
  });
  expect(outputs[1]).toEqual(outputs[3]);
});
