import { expect, test } from "vite-plus/test";
import { comparisons, maxRequests, supportsItems } from "./matrix";
import { pairedRows, summary } from "./report";
import { datasetSchema, type Sample } from "./dataset";
import { scan } from "./run";
import { simulation, simulatedOCR } from "./simulation";
import { extractOcrFlash } from "./ocrFlash";
import fixtures from "../fixtures/synthetic.json";

const sample = datasetSchema.parse(fixtures)[0];
const ocr: NonNullable<Sample["ocr"]> = { platform: "ios", ms: 125, lines: simulatedOCR(sample) };

const options = {
  sample: { ...sample, ocr },
  pipeline: "ocr-flash+clef-2",
  live: true,
  items: false,
  image: "fake-image",
  round: 1,
} as const;

const canned = simulation("cafe", false);

test("OCR text uploads require explicit selection and share a single verification input", async () => {
  expect(comparisons(false, true)).not.toContain("ocr-flash");
  expect(comparisons(false, true)).not.toContain("ocr-flash+clef-2");
  expect(supportsItems("ocr-flash")).toBe(false);
  expect(maxRequests(["ocr-flash", "ocr-flash+clef-2"], 300)).toBe(900);
  const inputs: object[] = [];

  const { row } = await scan({
    ...options,
    transport: async (model, input, signal) => {
      inputs.push(input);

      return canned(model, input, signal);
    },
  });

  expect(inputs).toHaveLength(2);
  expect(Object.keys(inputs[0]).sort()).toEqual(["fields", "model", "state"]);
  expect(inputs[0]).toMatchObject({
    model: "clairic-flash",
    state: sample.lines?.map((s) => s.replace(/\s+/g, " ")).join("\n"),
  });
  expect(inputs[1]).toMatchObject({ model: "clef-2", images: ["fake-image"] });
  expect(row.ocrMs).toBe(125);
  expect(row.extraction).toBeCloseTo((row.flashMs ?? 0) + 125);
  expect(row.rawTotal).toBe("correct");
  expect(JSON.stringify(row)).not.toContain("Cafe Mirador");
  expect(summary(pairedRows([row])).map((s) => s.calls)).toEqual([2, 1]);
});

test("a failed verifier preserves the matched unverified scan and its duration", async () => {
  const { row } = await scan({
    ...options,
    transport: async (model, input, signal) => {
      if ("questions" in input) throw new DOMException("timeout", "TimeoutError");

      return canned(model, input, signal);
    },
  });

  const [verified, before] = pairedRows([row]);
  expect(verified.status).toBe("timeout");
  expect(before).toMatchObject({
    status: "ok",
    stage: "extraction",
    score: { money: "correct" },
    ms: row.extraction,
    verification: null,
  });
  expect(before.calls).toEqual(["@cf/cloudflare/clairic-flash"]);
});

test("no paid fallback on missing, failed, empty or slow OCR", async () => {
  for (const [capture, status] of [
    [undefined, "error"],
    [{ ...ocr, failure: "error" }, "error"],
    [{ ...ocr, lines: [] }, "ok"],
    [{ ...ocr, ms: 2001 }, "timeout"],
  ] as const) {
    const { row } = await scan({
      ...options,
      sample: { ...sample, ocr: capture ? { ...capture, lines: [...capture.lines] } : undefined },
      transport: canned,
    });

    expect(row.status).toBe(status);
    expect(row.calls).toEqual([]);
  }
});

test.each([
  ["TOTAL 7,60 EUR", "7,60", "7.60", "EUR"],
  ["TOTAL €7,60", "7,60", "7.60", "EUR"],
  ["TOTAL € 7,60 EUR", "7,60", "7.60", "EUR"],
  ["TOTAL € 7,60 USD", "7,60", "7.60", null],
  ["TOTAL - € 7,60", "7,60", null, null],
  ["TOTAL 7,60 EUR−", "7,60", null, null],
  ["TOTAL (EUR 7,60)", "7,60", null, null],
  ["TOTAL 7,60", "7,60 EUR", "7.60", null],
  ["TOTAL $7,60", "7,60", "7.60", null],
  ["TOTAL 7,60 EUR\nTOTAL 7,60 USD", "7,60", "7.60", null],
  ["TOTAL 17,60 EUR", "7,60", null, null],
  ["TOTAL 17.600 EUR", "17.600", null, null],
  ["TOTAL -7,60 EUR", "7,60", null, null],
])(
  "anchors selected prices and currency to OCR evidence in %s",
  async (line, value, raw, currency) => {
    const field = { type: "text", valid: true, complete: true };

    const result = await extractOcrFlash(
      simulatedOCR({ ...sample, lines: line.split("\n") }),
      async () => ({
        model: "clairic-flash",
        truncated: false,
        answers: { total: { ...field, value }, merchant: { ...field, value: "hallucinated" } },
      }),
    );

    expect(result).toMatchObject({
      raw,
      receipt: { total: currency ? raw : null, currency, merchantName: null },
    });
  },
);
