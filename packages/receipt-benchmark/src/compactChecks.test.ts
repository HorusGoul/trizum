import { expect, test } from "vite-plus/test";
import { checkMarker, checkPrintedAmount, containsLabeledAmount } from "./compactChecks";
import { expandCompact } from "./compact";
import { datasetSchema } from "./dataset";
import { comparisons, maxRequests, supportsItems } from "./matrix";
import { pairedRows } from "./report";
import { scan } from "./run";
import { simulation } from "./simulation";
import fixtures from "../fixtures/synthetic.json";

const lines = (...rows: string[]) =>
  rows.map((text, i) => ({ text, x: 0, y: i / 10, height: 0.02 }));

const receipt = (amount: string, currency = "EUR", evidence = "€") =>
  expandCompact({ amount, currency, evidence, title: "Meal", merchant: null });

test.each([
  ["7,60", "EUR", "€", "7.60"],
  ["16.000", "IDR", "Rp.", "16000"],
  ["16.000", "IDR", "Jakarta", null],
  ["7.60", "EUR", "Lisbon", null],
  ["7.60", "EUR", "USD", null],
  ["7.60", "USD", "$", null],
  ["7.60", "USD", "Rp", null],
  ["0.00", "EUR", "EUR", null],
  ["800.01", "JPY", "JPY", null],
  ["800.00", "JPY", "JPY", "800.00"],
])("literal marker for %s %s with %s", (amount, code, evidence, expected) => {
  const checked = checkMarker(receipt(amount, code, evidence));
  expect(checked.total).toBe(expected);
  expect(checked.currency).toBe(expected ? code : null);
  expect(checked.titleSuggestions).toEqual(["Meal"]);
});

test.each([
  "17.60",
  "7,600",
  "-€7,60",
  "(7.60)",
  "7.60%",
  "ref7.60",
  "7.60 USD",
  "0.7.60",
  "7,60-",
])("withhold unsupported amount in %s", (value) => {
  expect(checkPrintedAmount(receipt("7.60"), lines(value)).amount.total).toBeNull();
});

test("amount evidence and adjacent currency evidence are independent", () => {
  const candidate = receipt("7.60", "EUR", "Lisbon");
  const checked = checkPrintedAmount(candidate, lines("EUR", "TOTAL 7,6"));
  expect(checked.amount).toEqual(candidate);
  expect(checked.both.total).toBeNull();
  expect(checkPrintedAmount(candidate, lines("TOTAL €7,60")).both).toEqual(candidate);
  expect(checkPrintedAmount(candidate, lines("7.60 EUR", "7.60 USD")).amount.total).toBeNull();
  const idr = receipt("16.000", "IDR", "Jakarta");
  expect(checkPrintedAmount(idr, lines("Rp.16.000")).both.total).toBe("16000");
  expect(checkPrintedAmount(idr, lines("Rp16,00")).amount.total).toBeNull();
  expect(containsLabeledAmount(lines("16,00"), "16000")).toBe(false);
  expect(containsLabeledAmount(lines("16.000"), "16000")).toBe(true);
});

test("one opt-in Gemma call supports all scores and keeps OCR local", async () => {
  const pipeline = "gemma-compact";
  expect(supportsItems(pipeline)).toBe(false);
  expect(comparisons(false, true)).not.toContain(pipeline);
  expect(maxRequests([pipeline], 300)).toBe(300);
  const sample = datasetSchema.parse(fixtures)[0];
  const options = { sample, pipeline, live: true, items: false, round: 1, image: "image" } as const;
  const canned = simulation(sample.id, false);
  const plain = await scan({ ...options, transport: canned });
  expect(pairedRows([plain.row])).toHaveLength(2);
  sample.ocr = { ms: 350, platform: "ios", lines: lines("private text", "7,60 EUR") };
  const requests: object[] = [];

  const { row } = await scan({
    ...options,
    transport: async (model, input, signal) => {
      requests.push(input);

      return canned(model, input, signal);
    },
  });

  expect(requests).toHaveLength(1);
  expect(row.calls).toEqual(["@cf/google/gemma-4-26b-a4b-it"]);
  expect(JSON.stringify([row, requests])).not.toContain("private text");
  expect(row.ocrHasTotal).toBe(true);
  const paired = pairedRows([row]);
  expect(paired.map((r) => r.score?.money)).toEqual(["correct", "correct", "correct", "correct"]);
  expect(paired[2].ms).toBe((row.ms ?? 0) + 350);
  expect(paired[0].ocrMs).toBeUndefined();

  const failed = await scan({
    ...options,
    transport: async () => {
      throw new Error("failed");
    },
  });

  expect(pairedRows([failed.row]).map((r) => r.status)).toEqual(Array(4).fill("error"));
  sample.ocr.failure = "timeout";
  expect((await scan({ ...options, transport: canned })).row.printedScores?.both.total).toBe(
    "miss",
  );
});
