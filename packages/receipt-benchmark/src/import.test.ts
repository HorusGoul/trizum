import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, test } from "vite-plus/test";
import { pick, rupiah, transcriptTotal } from "./import";
import { archive } from "./sources";
import { datasetSchema } from "./dataset";
import { simulation } from "./simulation";
import { scan } from "./run";
import { summarize } from "./score";
import { mlx } from "./local";
import { extractClairic, extractClairicText } from "./clairic";

test("sampling is deterministic across source order and rejects insufficient pools", () => {
  const pool = Array.from({ length: 20 }, (_, i) => ({ key: String(i) }));
  const result = pick(pool, 6, "abc");
  expect(pick([...pool].reverse(), 6, "abc")).toEqual(result);
  expect(new Set(result).size).toBe(6);
  expect(pick(pool, 6, "other")).not.toEqual(result);
  expect(() => pick(pool, 21, "abc")).toThrow("Insufficient");
});

test.each([
  ["Rp. 91,000", "91000"],
  ["9.500,00", "9500.00"],
  ["@ 27.000", "27000"],
  ["1,565,938", "1565938"],
  ["*1000", "1000"],
  ["0.00", "0.00"],
])("normalizes CORD rupiah %s", (source, expected) => {
  expect(rupiah(source)).toBe(expected);
});

test("keeps missing unit prices distinct from zero and rejects malformed amounts", () => {
  expect(rupiah()).toBeNull();
  expect(() => rupiah("1,2.50")).toThrow("Unexpected CORD price");
});

test("transcripts must contain one unambiguous total", () => {
  expect(transcriptTotal("SUB TOTAL: 17.50\r\nTOTAL: $20.01\r\nChange 0.99")).toBe("20.01");
  expect(transcriptTotal("Total 10.00\nTOTAL 20.00")).toBeUndefined();
  expect(transcriptTotal("Sub Total 1.20")).toBeUndefined();
  expect(transcriptTotal("Total\n$12.00")).toBeUndefined();
});

test("downloaded and cached bytes must match the pinned checksum", async () => {
  const dir = await mkdtemp(join(tmpdir(), "receipt-import-"));
  const calls: Parameters<typeof fetch>[0][] = [];

  const send: typeof fetch = async (url) => {
    calls.push(url);

    return new Response("modified");
  };

  try {
    await expect(archive("cord.zip", dir, send)).rejects.toThrow("SHA-256");
    await writeFile(join(dir, "cord.zip"), "modified");
    await expect(archive("cord.zip", dir, send)).rejects.toThrow("SHA-256");
    expect(calls).toHaveLength(1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("partial labels score only known fields, while null explicitly expects no offer", async () => {
  const labels = [
    { total: "7.60" },
    { total: "7.60", currency: "EUR" },
    { items: [] },
    { total: null, currency: null },
  ];

  const rows = [];

  for (const expected of labels) {
    const [sample] = datasetSchema.parse([{ id: "cafe", lines: ["test"], expected }]);

    const { row } = await scan({
      sample,
      pipeline: "clairic-flash",
      round: 1,
      image: "fake",
      items: false,
      live: false,
      transport: simulation("cafe", false),
    });

    rows.push(row);
  }

  expect(rows[0].score).toMatchObject({ total: "correct", money: "unrated", currency: "unrated" });
  expect(rows[2].score?.total).toBe("unrated");
  expect(summarize(rows)).toMatchObject({
    total: { labeled: 3, correct: 2, wrong: 1, coverage: 1 },
    money: { labeled: 2, correct: 1, wrong: 1, coverage: 1, precision: 0.5 },
  });
});

test("local MLX uses the fixed loopback endpoint and refuses redirects and incompatible models", async () => {
  const requests: Parameters<typeof fetch>[] = [];

  const send: typeof fetch = async (...args) => {
    requests.push(args);

    return new Response(null, { status: 503 });
  };

  await expect(extractClairic("fake", mlx(send), "clairic-flash", false)).rejects.toThrow(
    "Local inference",
  );
  await expect(extractClairic("fake", mlx(send), "clairic", false)).rejects.toThrow(
    "Expected Clairic Flash",
  );
  expect(requests).toHaveLength(1);
  expect(requests[0][0]).toBe("http://127.0.0.1:8093/v1/systemone");
  expect(requests[0][1]?.redirect).toBe("error");
});

test.each([
  ["42,47 EUR", "42.47", "EUR"],
  ["€1.250,00", "1250.00", "EUR"],
  ["US$ 18.20", "18.20", "USD"],
  ["42,47", null, null],
  ["$42.47", null, null],
  ["EUR 42 USD", null, null],
  ["45.000 EUR", null, null],
  ["0,00 EUR", null, null],
  ["-12.40 EUR", null, null],
  ["42,47 EUR 13,00 EUR", null, null],
])("local text fields require unambiguous printed money in %s", async (value, total, currency) => {
  const answer = { type: "text", valid: true, complete: true, value };

  const response = {
    model: "clairic-flash",
    truncated: false,
    answers: { total: answer, merchant: { ...answer, value: "Cafe" } },
  };

  expect(await extractClairicText("image", async () => response)).toMatchObject({
    total,
    currency,
    merchantName: "Cafe",
  });
  expect(
    await extractClairicText("image", async () => ({ ...response, truncated: true })),
  ).toMatchObject({ total: null, merchantName: null });
  answer.valid = false;
  expect(await extractClairicText("image", async () => response)).toMatchObject({ total: null });
});
