import { z } from "zod";
import type { Receipt } from "../../pwa/src/lib/api/receiptContract";
import { getReceiptSuggestions } from "../../pwa/src/lib/receiptSuggestions";
import type { Sample } from "./dataset";

const outcome = z.enum(["correct", "wrong", "miss", "absent", "unrated"]);

type Outcome = z.infer<typeof outcome>;

function judge(actual: string | null, expected: string | null): Outcome {
  if (actual === null) return expected === null ? "absent" : "miss";

  return actual === expected ? "correct" : "wrong";
}

function decimal(text: string | null) {
  if (text === null) return null;

  return text.includes(".") ? text.replace(/0+$/, "").replace(/\.$/, "") : text;
}

function itemKey(item: Receipt["items"][number]) {
  return JSON.stringify([
    item.name.normalize(),
    item.quantity,
    decimal(item.unitPrice),
    decimal(item.lineTotal),
  ]);
}

function scoreItems(actual: Receipt["items"], expected: Receipt["items"]) {
  const remaining = expected.map(itemKey);
  let matched = 0;

  for (const item of actual) {
    const i = remaining.indexOf(itemKey(item));

    if (i === -1) continue;
    remaining.splice(i, 1);
    matched++;
  }

  return { expected: expected.length, actual: actual.length, matched };
}

export const scores = z.object({
  total: outcome,
  currency: outcome,
  money: outcome,
  title: z.enum(["accepted", "review", "missing", "unrated", "unexpected", "absent"]),
  lines: z.object({ expected: z.number(), actual: z.number(), matched: z.number() }).nullable(),
});

export function scoreAmount(amount: string | null, expected: Sample["expected"]) {
  return expected.total === undefined ? "unrated" : judge(decimal(amount), decimal(expected.total));
}

export function score(sample: Sample, receipt: Receipt, items: boolean) {
  const { expected, partyCurrency } = sample;
  const draft = { name: "", amount: 0, currency: partyCurrency };
  const offer = getReceiptSuggestions({ receipt, partyCurrency, current: draft, baseline: draft });
  const amount = items || offer.amount !== undefined ? decimal(receipt.total) : null;

  const currency = items
    ? receipt.currency
    : (offer.currency ?? (amount !== null ? partyCurrency : null));

  const total = scoreAmount(amount, expected);
  const code = expected.currency === undefined ? "unrated" : judge(currency, expected.currency);

  const money: Outcome =
    total === "unrated" || code === "unrated"
      ? "unrated"
      : amount === null
        ? total
        : total === "correct" && code === "correct"
          ? "correct"
          : "wrong";

  const title = offer.name;
  const labels = expected.titles;
  const normalize = (text: string) => text.normalize().trim().toLowerCase();
  let grade: z.infer<typeof scores>["title"] = "unrated";

  if (labels) {
    if (!title) grade = labels.length ? "missing" : "absent";
    else if (!labels.length) grade = "unexpected";
    else
      grade = labels.some((label) => normalize(label) === normalize(title)) ? "accepted" : "review";
  }

  return {
    total,
    currency: code,
    money,
    title: grade,
    lines: items && expected.items ? scoreItems(receipt.items, expected.items) : null,
  };
}

export const rowSchema = z.object({
  id: z.string(),
  tags: z.array(z.string()),
  pipeline: z.string(),
  round: z.number(),
  status: z.enum(["ok", "error", "timeout"]),
  stage: z.enum(["extraction", "verification"]),
  ocrMs: z.number().optional(),
  flashMs: z.number().optional(),
  rawTotal: outcome.optional(),
  ocrHasTotal: z.boolean().optional(),
  compactOcrMs: z.number().nonnegative().optional(),
  markerScore: scores.optional(),
  printedScores: z.object({ amount: scores, both: scores }).optional(),
  beforeClef: z
    .object({ score: scores, usd: z.number().nullable(), knownUsd: z.number().optional() })
    .optional(),
  extraction: z.number().nullable(),
  verification: z.number().nullable(),
  ms: z.number().nullable(),
  usd: z.number().nullable(),
  knownUsd: z.number().optional(),
  score: scores.nullable(),
  source: z.string(),
  calls: z.array(z.string()).optional(),
  failure: z.string().optional(),
  invalidField: z
    .enum(["merchantName", "currency", "currencyEvidence", "total", "titleSuggestions"])
    .optional(),
  hasTotal: z.boolean().optional(),
  hasCurrency: z.boolean().optional(),
  expectedItems: z.number().int().nonnegative().nullable(),
});

export type Row = z.infer<typeof rowSchema>;

function percentile(values: number[], p: number) {
  return values.length ? values[Math.ceil(values.length * p) - 1] : null;
}

function ratio(n: number, d: number) {
  return d ? n / d : null;
}

export function summarize(rows: Row[]) {
  const measured = rows.flatMap((row) => (row.ms === null ? [] : [row.ms])).sort((a, b) => a - b);
  const successful = rows.flatMap((row) => (row.score ? [row.score] : []));

  const dollars = rows.every((row) => row.usd !== null)
    ? rows.reduce((sum, row) => sum + (row.usd ?? 0), 0)
    : null;

  const lines = successful.flatMap((row) => (row.lines ? [row.lines] : []));
  const matchedLines = lines.reduce((n, x) => n + x.matched, 0);
  const returnedLines = lines.reduce((n, x) => n + x.actual, 0);
  const labeledItems = rows.reduce((n, row) => n + (row.expectedItems ?? 0), 0);

  const count = (field: "total" | "currency" | "money") => {
    const correct = successful.filter((score) => score[field] === "correct").length;
    const wrong = successful.filter((score) => score[field] === "wrong").length;

    const labeled = rows.filter(
      (row) =>
        (field === "currency" || row.hasTotal !== false) &&
        (field === "total" || row.hasCurrency !== false),
    ).length;

    return {
      labeled,
      correct,
      wrong,
      precision: ratio(correct, correct + wrong),
      coverage: ratio(correct + wrong, labeled),
    };
  };

  const money = count("money");
  const transcriptions = rows.filter((row) => row.ocrHasTotal !== undefined);

  const median = (key: "extraction" | "verification" | "ocrMs" | "flashMs") =>
    percentile(
      rows.flatMap((row) => (row[key] == null ? [] : [row[key]])).sort((a, b) => a - b),
      0.5,
    );

  const titles = successful.filter(
    (score) => score.title === "accepted" || score.title === "review",
  );

  return {
    scans: rows.length,
    transcribed: transcriptions.length
      ? {
          found: transcriptions.filter((r) => r.ocrHasTotal).length,
          labeled: transcriptions.length,
        }
      : null,
    calls: rows.every((r) => r.calls) ? rows.reduce((n, r) => n + (r.calls?.length ?? 0), 0) : null,
    errors: rows.length - successful.length,
    timeouts: rows.filter((r) => r.status === "timeout").length,
    money,
    total: count("total"),
    currency: count("currency"),
    correctCoverage: ratio(money.correct, money.labeled),
    titleMatch: ratio(titles.filter((score) => score.title === "accepted").length, titles.length),
    titleCoverage: ratio(
      titles.length,
      titles.length + successful.filter((s) => s.title === "missing").length,
    ),
    fallbackRate: rows.some((r) => r.pipeline === "hybrid+clef-2")
      ? ratio(rows.filter((r) => r.source.endsWith("+clairic-flash")).length, rows.length)
      : null,
    unexpectedTitles: successful.filter((score) => score.title === "unexpected").length,
    matchedLines,
    returnedLines,
    expectedLines: labeledItems,
    fastCorrect: measured.length
      ? rows.filter((r) => r.score?.total === "correct" && r.ms !== null && r.ms <= 2000).length
      : null,
    fastWrong: measured.length
      ? rows.filter((r) => r.score?.total === "wrong" && r.ms !== null && r.ms <= 2000).length
      : null,
    rateLimited: rows.filter((r) => r.failure === "HTTP 429").length,
    itemF1: ratio(2 * matchedLines, labeledItems + returnedLines),
    p50: percentile(measured, 0.5),
    p90: percentile(measured, 0.9),
    p95: percentile(measured, 0.95),
    extraction: median("extraction"),
    verification: median("verification"),
    ocrMs: median("ocrMs"),
    flashMs: median("flashMs"),
    rawTotal: rows.some((r) => r.rawTotal !== undefined)
      ? {
          correct: rows.filter((r) => r.rawTotal === "correct").length,
          wrong: rows.filter((r) => r.rawTotal === "wrong").length,
        }
      : null,
    perThousand: dollars === null ? null : ratio(dollars * 1000, rows.length),
    perCorrect:
      dollars === null || money.labeled !== rows.length ? null : ratio(dollars, money.correct),
  };
}
