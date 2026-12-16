import { expect, test } from "vite-plus/test";
import { expandCompact } from "./compact";
import { comparisons, supportsItems } from "./matrix";
import { datasetSchema } from "./dataset";
import { simulation } from "./simulation";
import { scan } from "./run";
import fixtures from "../fixtures/synthetic.json";

test.each([
  ["16.000", "IDR", "Jakarta", "16000"],
  ["16,000", "IDR", "Rp", "16000"],
  ["1.248.000", "IDR", "IDR", "1248000"],
  ["16.000", "EUR", "€", null],
  ["16.000", "IDR", null, null],
  ["16.000", "IDR", "USD", null],
  ["1,240.55", "USD", "US$", "1240.55"],
  ["1.040,04", "EUR", "€", "1040.04"],
  ["16,00", "EUR", "EUR", "16.00"],
  ["12.00", "USD", "$", null],
  ["12.00", null, null, null],
  ["1.000,050", "IDR", "Rp", null],
  ["1.23.456", "IDR", "Rp", null],
  ["9.999.999.999.999", "IDR", "Rp", null],
])("compact extraction parses %s with %s and %s", (amount, currency, evidence, total) => {
  expect(expandCompact({ amount, currency, evidence, merchant: null, title: null }).total).toBe(
    total,
  );
});

test("compact extraction is opt-in and forwards normalized amounts to Clef 2", async () => {
  const pipeline = "gemma-compact+clef-2";
  expect(supportsItems(pipeline)).toBe(false);
  expect(comparisons(false, true)).not.toContain(pipeline);
  const sample = datasetSchema.parse(fixtures)[0];
  const inputs: object[] = [];
  const canned = simulation("cafe", false);

  const { row } = await scan({
    sample,
    image: "image",
    live: true,
    items: false,
    round: 1,
    pipeline,
    transport: async (model, input, signal) => {
      inputs.push(input);

      if ("messages" in input) {
        const data = {
          merchant: null,
          amount: "16.000",
          currency: "IDR",
          evidence: "Rp",
          title: null,
        };

        return { choices: [{ finish_reason: "stop", message: { content: JSON.stringify(data) } }] };
      }

      return canned(model, input, signal);
    },
  });

  expect(inputs[0]).toMatchObject({
    response_format: { json_schema: { name: "compact", strict: true } },
  });
  expect(inputs[1]).toMatchObject({
    model: "clef-2",
    state: { receipt: { total: "16000", currency: "IDR", currencyEvidence: "Rp" } },
  });
  expect(row.status).toBe("ok");
  expect(row.calls).toEqual(["@cf/google/gemma-4-26b-a4b-it", "@cf/cloudflare/clef-2"]);
});
