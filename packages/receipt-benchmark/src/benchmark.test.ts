import { expect, test } from "vite-plus/test";
import { datasetSchema, prepare, type Sample } from "./dataset";
import { pipelineSchema, scan, type Scan } from "./run";
import { cost, cloudflare, rates, type Transport } from "./transport";
import { simulation, simulatedOCR } from "./simulation";
import { score, summarize } from "./score";
import { render, runSchema } from "./report";
import fixtures from "../fixtures/synthetic.json";

const samples = datasetSchema.parse(fixtures);
const cafe = samples[0];

function options(sample: Sample = cafe): Scan {
  return {
    sample,
    pipeline: "clairic-flash+clef-2",
    live: false,
    items: false,
    image: "fake-image",
    round: 1,
    transport: simulation(sample.id, false),
  };
}

test("requires unique opaque case IDs, supported currencies and one image source", async () => {
  expect(datasetSchema.safeParse([cafe, cafe]).success).toBe(false);

  for (const override of [
    { image: "also.png" },
    { lines: undefined },
    { partyCurrency: "ABC" },
    { id: "bad/path" },
  ]) {
    expect(datasetSchema.safeParse([{ ...cafe, ...override }]).success).toBe(false);
  }

  expect(await prepare({ ...cafe, lines: ["A & <B>"] }, "")).toMatch(
    /^data:image\/jpeg;base64,\/9j/,
  );
});

test("runs every suggestion pipeline without reporting simulated time or price", async () => {
  for (const pipeline of pipelineSchema.options) {
    const { row } = await scan({ ...options(), pipeline });
    expect(row).toMatchObject({
      status: "ok",
      score: { money: "correct", title: "accepted" },
      usd: null,
      ms: null,
    });
  }
});

test("sends the original image, never labels, with the selected model and verifier", async () => {
  const models: string[] = [];
  const inputs: Parameters<Transport>[1][] = [];
  const canned = simulation("market", true);
  const sample = { ...samples[1], expected: { ...samples[1].expected, titles: ["SECRET"] } };

  const transport: Transport = async (model, input, signal) => {
    models.push(model);
    expect(signal).toBeDefined();
    expect(JSON.stringify(input)).not.toContain("SECRET");
    expect(input).toMatchObject({ images: ["fake-image"] });

    inputs.push(input);

    return canned(model, input, signal);
  };

  const { row } = await scan({
    ...options(sample),
    pipeline: "clairic+clef-2",
    transport,
    items: true,
  });

  expect(inputs[0]).toMatchObject({
    fields: { items: { type: "list", items: { type: "object" } } },
  });
  expect(inputs[1]).toMatchObject({ model: "clef-2" });
  expect(models).toEqual(["@cf/cloudflare/clairic", "@cf/cloudflare/clef-2"]);
  expect(row.score?.lines).toEqual({ matched: 1, actual: 1, expected: 2 });
  expect(summarize([row]).itemF1).toBeCloseTo(2 / 3);
  expect(summarize([row, { ...row, score: null, status: "error" }]).itemF1).toBeCloseTo(2 / 5);
});

test("verification suppresses false offers on non-receipts", async () => {
  const poster = options(samples.find((s) => s.id === "poster"));
  const raw = await scan({ ...poster, pipeline: "clairic-flash" });
  const checked = await scan(poster);
  expect(raw.row.score).toMatchObject({ money: "wrong", title: "unexpected" });
  expect(checked.row.score).toMatchObject({ money: "absent", title: "absent" });
});

test("scores duplicate rows separately and compares exact decimals", async () => {
  const sample = samples.find((s) => s.id === "duplicate");
  const item = sample?.expected.items?.[0];
  const { receipt } = await scan(options());

  if (!receipt || !sample || !item) throw new Error("Missing fixture");

  const result = score(
    sample,
    { ...receipt, items: [item], total: "19.980", currency: sample.expected.currency ?? null },
    true,
  );

  expect(result).toMatchObject({ total: "correct", lines: { matched: 1, actual: 1, expected: 2 } });
});

test("native replay uses captured timings, no network and the 2s deadline", async () => {
  const ocr = { platform: "ios" as const, ms: 155, lines: simulatedOCR(cafe) };
  const calls: string[] = [];

  const transport: Transport = async (model) => {
    calls.push(model);
    throw new Error("unexpected network");
  };

  const data: Scan = { ...options({ ...cafe, ocr }), live: true, pipeline: "native", transport };
  const { row } = await scan(data);
  expect(row.ms).toBeGreaterThanOrEqual(155);
  expect(row).toMatchObject({ usd: 0, source: "ios", score: { money: "correct" } });
  const slow = await scan({ ...data, sample: { ...cafe, ocr: { ...ocr, ms: 2500 } } });
  expect(slow.row.status).toBe("timeout");
  expect(calls).toEqual([]);
});

test("an ambiguous native reading uses Flash then Clef 2, without Gemma", async () => {
  const calls: string[] = [];
  const data = options();

  const result = await scan({
    ...data,
    pipeline: "hybrid+clef-2",
    sample: { ...cafe, lines: ["?"] },
    transport: async (model, input, signal) => {
      calls.push(model);

      return data.transport(model, input, signal);
    },
  });

  expect(calls).toEqual(["@cf/cloudflare/clairic-flash", "@cf/cloudflare/clef-2"]);
  expect(result.row.score?.money).toBe("correct");
  const clear = await scan({ ...data, pipeline: "hybrid+clef-2" });
  expect(summarize([result.row, clear.row]).fallbackRate).toBe(0.5);
});

test("keeps timeouts in coverage and percentiles without leaking provider details", async () => {
  const data = options();

  const { row } = await scan({
    ...data,
    live: true,
    transport: async (model, input, signal) => {
      if ("questions" in input) throw new DOMException("sensitive content", "TimeoutError");

      return data.transport(model, input, signal);
    },
  });

  expect(row).toMatchObject({ status: "timeout", stage: "verification", score: null });
  expect(JSON.stringify(row)).not.toContain("sensitive");
  const ok = await scan(data);

  const summary = summarize([
    { ...ok.row, ms: 25, usd: 0.005 },
    { ...row, ms: 50 },
  ]);

  expect(summary).toMatchObject({
    errors: 1,
    timeouts: 1,
    perThousand: null,
    money: { coverage: 0.5, precision: 1 },
    p50: 25,
    p90: 50,
    p95: 50,
  });
});

test("prices both token formats without treating missing usage as free", () => {
  expect(cost("@cf/cloudflare/clairic", { usage: { input_tokens: 1000 } })).toBeCloseTo(0.00024, 8);
  expect(
    cost("@cf/google/gemma-4-26b-a4b-it", {
      usage: { prompt_tokens: 1000, completion_tokens: 500 },
    }),
  ).toBeCloseTo(0.00025, 8);
  expect(cost("@cf/google/gemma-4-26b-a4b-it", { usage: { input_tokens: 50 } })).toBeNull();
  expect(cost("@cf/cloudflare/clef-2", {})).toBeNull();
});

test("REST adapter rejects bad envelopes and does not follow redirects", async () => {
  const requests: Parameters<typeof fetch>[0][] = [];
  const optionsSent: RequestInit[] = [];

  const send: typeof fetch = async (url, init) => {
    requests.push(url);

    if (init) optionsSent.push(init);

    return Response.json({ success: false, result: {} });
  };

  const transport = cloudflare("a".repeat(32), "secret", send);
  const { row } = await scan({ ...options(), transport });
  expect(optionsSent[0]).toMatchObject({
    method: "POST",
    redirect: "error",
    headers: { Authorization: "Bearer secret" },
  });
  expect(requests[0]).toMatch(/ai\/run\/@cf\/cloudflare\/clairic-flash$/);
  expect(row.status).toBe("error");
});

test("a standalone report escapes imported rows and omits images and merchant names", async () => {
  const { row } = await scan(options());

  const run = runSchema.parse({
    version: 1,
    rates,
    created: "now",
    revision: "test",
    digest: "sha",
    live: false,
    items: false,
    rows: [{ ...row, id: "<script>alert(1)</script>" }],
  });

  const html = render(run);
  expect(html).toContain("&lt;script&gt;");
  expect(html).toContain("Offline simulation");
  expect(html).not.toMatch(/<script>alert|Cafe Mirador|fake-image|Latency and estimated cost/);
  expect(render({ ...run, live: true })).toContain("Latency and estimated cost");
});

test("distinguishes high title match from low coverage", async () => {
  const { row } = await scan(options());
  const empty = await scan({ ...options(), sample: { ...cafe, lines: ["?"] }, pipeline: "native" });
  expect(summarize([row, empty.row])).toMatchObject({ titleMatch: 1, titleCoverage: 0.5 });
});

test("the baseline and verifier experiment keep the same Gemma request", async () => {
  const models: string[] = [];
  const requests: Parameters<Transport>[1][] = [];
  const data = options();

  const transport: Transport = async (model, input, signal) => {
    models.push(model);
    requests.push(input);

    return data.transport(model, input, signal);
  };

  await scan({ ...data, pipeline: "gemma+clef", transport });
  await scan({ ...data, pipeline: "gemma+clef-2", transport });
  expect(models).toEqual([
    "@cf/google/gemma-4-26b-a4b-it",
    "@cf/cloudflare/clef",
    "@cf/google/gemma-4-26b-a4b-it",
    "@cf/cloudflare/clef-2",
  ]);
  expect(requests[0]).toEqual(requests[2]);
  expect(requests[1]).toMatchObject({ model: "clef" });
  expect(requests[3]).toMatchObject({ model: "clef-2" });
});

test("cost estimates include both extraction and verification", async () => {
  const data = options();

  const transport: Transport = async (model, input, signal) => {
    const result = await data.transport(model, input, signal);

    return Object.assign({}, result, { usage: { input_tokens: 1000, output_tokens: 100 } });
  };

  const { row } = await scan({ ...data, live: true, transport });
  expect(row.usd).toBeCloseTo(0.00034, 8);
  expect(summarize([row]).perThousand).toBeCloseTo(0.34);
});

test("valid Clairic rows survive an invalid total and localized printed prices", async () => {
  const ok = { valid: true, complete: true };
  const item = { name: "Cable", quantity: null, unitPrice: "1.299,90 €", lineTotal: "39,98 EUR" };

  const response = {
    model: "clairic-27b",
    truncated: true,
    answers: {
      details: {
        ...ok,
        type: "object",
        value: { merchantName: "Example", currencyMarker: "EUR", purchaseTitle: null },
      },
      total: { ...ok, type: "number", valid: false, value: null },
      items: {
        ...ok,
        type: "list",
        value: [
          item,
          { ...item, unitPrice: "2.500", lineTotal: "$5.20" },
          { ...item, unitPrice: "USD 9 EUR", lineTotal: "2.00 3.00" },
        ],
      },
    },
  };

  const data: Scan = {
    ...options(),
    items: true,
    pipeline: "clairic+clef-2",
    transport: async (model, input, signal) =>
      "questions" in input ? simulation("cafe", true)(model, input, signal) : response,
  };

  const { receipt } = await scan(data);
  expect(receipt).toMatchObject({
    total: null,
    merchantName: "Example",
    items: [
      { unitPrice: "1299.90", lineTotal: "39.98" },
      { unitPrice: null, lineTotal: "5.20" },
      { unitPrice: null, lineTotal: null },
    ],
  });
  expect((await scan({ ...data, pipeline: "clairic-flash" })).row.status).toBe("error");
  response.answers.items.complete = false;
  expect((await scan(data)).row.status).toBe("error");
});
