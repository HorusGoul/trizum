import { checkMarker, checkPrintedAmount, containsLabeledAmount } from "./compactChecks";
import { compactGemma } from "./compact";
import { isVisionCandidate, visionTransport } from "./visionModels";
import type { localPipeline } from "./local";
import { vision, mlx } from "./local";
import { simulatedOCR } from "./simulation";
import { z } from "zod";
import { extractGemmaCandidates } from "../../pwa/api/premium/receiptExtraction";
import { verifyReceipt } from "../../pwa/api/premium/receiptVerification";
import { getPrintedReceiptCurrency } from "../../pwa/src/lib/receiptCurrency";
import { receiptSchema, type Receipt } from "../../pwa/src/lib/api/receiptContract";
import { extractClairic, extractClairicText } from "./clairic";
import { extractOcrFlash } from "./ocrFlash";
import { parseReceiptLines } from "./ocr";
import type { Sample } from "./dataset";
import { score, scoreAmount, rowSchema, type Row } from "./score";
import { InferenceError, cost, provider, type Transport } from "./transport";

export const pipelineSchema = z.enum([
  "qwen-3.8+clef-2",
  "deepseek-v4.1-flash+clef-2",
  "moondream-3.1+clef-2",
  "moondream-iso+clef-2",
  "gemma+clef",
  "gemma+clef-2",
  "gemma-grouping+clef-2",
  "gemma-compact",
  "gemma-compact+clef-2",
  "clairic+clef-2",
  "clairic-flash+clef-2",
  "clairic-flash",
  "clairic-flash-text",
  "clairic-flash-text+clef-2",
  "native+clef-2",
  "native",
  "ocr-flash",
  "ocr-flash+clef-2",
  "hybrid+clef-2",
]);

export type Pipeline = z.infer<typeof pipelineSchema>;

export interface Scan {
  sample: Sample;
  image: string;
  pipeline: Pipeline | z.infer<typeof localPipeline>;
  round: number;
  items: boolean;
  live: boolean;
  transport: Transport;
}

function native(lines: ReturnType<typeof parseReceiptLines>): Receipt | null {
  if (!lines) return null;
  const currency = getPrintedReceiptCurrency(lines.currencyEvidence);

  if (!currency) return null;

  return { ...lines, currency, currencyEvidenceSource: "printed", items: [], titleSuggestions: [] };
}

// Opt-in diagnostic. Change only the extraction prompt, keeping the production
// image, response schema and Clef 2 questions identical to the baseline.
function withGroupingGuidance(input: Extract<Parameters<Transport>[1], { messages: unknown }>) {
  const [system, user] = input.messages;

  const guidance =
    "Check the scale of the final total. Compare separators across prices on the receipt. A separator followed by three digits commonly groups thousands, especially on Indonesian rupiah receipts. For example Rp 47.500 or Rp 47,500 means 47500, never 47.50. Preserve every printed digit when removing grouping. Distinguish decimal prices such as 47,50 from grouped amounts. Do not infer the country or currency from punctuation alone. If the scale remains uncertain, leave the total null.";

  return {
    ...input,
    messages: [{ ...system, content: system.content + "\n" + guidance }, user] as const,
  };
}

export async function scan({ sample, image, pipeline, round, items, live, transport }: Scan) {
  const start = performance.now();
  let usd: number | null = live ? 0 : null;

  const call: Transport = async (model, input, signal) => {
    row.calls?.push(model);

    const response = await transport(
      model,
      pipeline === "gemma-grouping+clef-2" && "messages" in input
        ? withGroupingGuidance(input)
        : input,
      signal,
    );

    const price = cost(model, response);

    if (live && price !== null) row.knownUsd = (row.knownUsd ?? 0) + price;
    usd = usd === null || price === null ? null : usd + price;

    return response;
  };

  const [extractor, verifier] = pipeline.split("+");

  const ai = provider(
    isVisionCandidate(pipeline) ? visionTransport(call, pipeline) : call,
    verifier === "clef" ? "clef" : "clef-2",
  );

  const context = { partyCurrency: sample.partyCurrency, locale: sample.locale };

  const row: Row = {
    id: sample.id,
    tags: sample.tags,
    pipeline,
    round,
    source: extractor,
    calls: [],
    hasTotal: sample.expected.total !== undefined,
    hasCurrency: sample.expected.currency !== undefined,
    expectedItems: items ? (sample.expected.items?.length ?? null) : null,
    stage: "extraction",
    status: "ok",
    score: null,
    extraction: null,
    verification: null,
    ms: null,
    usd: null,
  };

  if (pipeline === "gemma-compact") row.compactOcrMs = live ? sample.ocr?.ms : 0;

  // Null records a planned pair even when every extraction fails.
  if (
    !items &&
    (isVisionCandidate(pipeline) ||
      pipeline === "gemma+clef-2" ||
      pipeline === "gemma-compact+clef-2" ||
      pipeline === "ocr-flash+clef-2")
  )
    row.beforeClef = null;
  let deviceMs = 0;
  let verificationStart = 0;
  let receipt: Receipt | null = null;

  try {
    if (extractor === "vision" || extractor === "vision-fast") {
      receipt = native(parseReceiptLines(await vision(image, extractor === "vision-fast")));
    } else if (extractor === "gemma-compact") {
      if (items) throw new Error("Suggestions only");
      receipt = await compactGemma(image, call);

      if (!verifier) {
        row.markerScore = score(sample, checkMarker(receipt), false);

        const capture = live
          ? sample.ocr
          : { lines: simulatedOCR(sample), ms: 0, failure: undefined };

        if (capture) {
          const checked = checkPrintedAmount(receipt, capture.failure ? [] : capture.lines);
          row.printedScores = {
            amount: score(sample, checked.amount, false),
            both: score(sample, checked.both, false),
          };
        }
      }
    } else if (extractor === "clairic-flash-text") {
      receipt = await extractClairicText(image, call, 4000);
    } else if (extractor === "clairic-text") {
      receipt = await extractClairicText(image, mlx());
    } else if (extractor === "clairic-mlx") {
      receipt = await extractClairic(image, mlx(), "clairic-flash", items, 180_000);
    } else if (extractor === "native" || extractor === "hybrid" || extractor === "ocr-flash") {
      const capture = live
        ? sample.ocr
        : { platform: "simulated", ms: 0, lines: simulatedOCR(sample) };

      if (!capture || items) throw new Error("Missing OCR capture");
      deviceMs = Math.min(2000, capture.ms);
      row.source = capture.platform;

      if (live) row.ocrMs = deviceMs;

      if (extractor === "ocr-flash") row.pipeline = capture.platform + "-" + pipeline;

      if ("failure" in capture && capture.failure && extractor !== "hybrid")
        throw new DOMException(
          "Vision failed",
          capture.failure === "timeout" ? "TimeoutError" : "Error",
        );

      if (capture.ms >= 2000 && extractor !== "hybrid")
        throw new DOMException("OCR deadline", "TimeoutError");

      if (extractor === "ocr-flash") {
        const candidate = await extractOcrFlash(capture.lines, call);
        receipt = candidate.receipt;
        row.rawTotal = scoreAmount(candidate.raw, sample.expected);
      } else
        receipt =
          capture.ms >= 2000 || ("failure" in capture && capture.failure)
            ? null
            : native(parseReceiptLines(capture.lines));

      if (!receipt && extractor === "hybrid") {
        row.source += "+clairic-flash";
        receipt = await extractClairic(image, call, "clairic-flash", false);
      }
    } else if (
      extractor === "gemma" ||
      extractor === "gemma-grouping" ||
      isVisionCandidate(pipeline)
    ) {
      if (isVisionCandidate(pipeline) && items) throw new Error("Suggestions only");
      receipt = await extractGemmaCandidates(image, ai, { ...context, includeItems: items });
    } else {
      receipt = await extractClairic(
        image,
        call,
        extractor === "clairic" ? "clairic" : "clairic-flash",
        items,
      );
    }

    receipt ??= {
      merchantName: null,
      titleSuggestions: [],
      currency: null,
      currencyEvidence: null,
      currencyEvidenceSource: null,
      total: null,
      items: [],
    };

    if (row.beforeClef === null) {
      row.beforeClef = { score: score(sample, receipt, false), usd, knownUsd: row.knownUsd };
    }

    if (
      verifier &&
      (receipt.merchantName ||
        receipt.currency ||
        receipt.total ||
        receipt.titleSuggestions.length ||
        receipt.items.length)
    ) {
      verificationStart = performance.now();
      row.stage = "verification";
      receipt = await verifyReceipt(image, receipt, ai, context);
    }

    receipt = receiptSchema.parse(receipt);
    row.score = score(sample, receipt, items);
    row.usd = usd;
  } catch (error) {
    row.status =
      error instanceof Error &&
      (["TimeoutError", "AbortError"].includes(error.name) ||
        ("code" in error && error.code === "ETIMEDOUT"))
        ? "timeout"
        : "error";
    row.failure =
      error instanceof InferenceError
        ? "HTTP " + error.status
        : error instanceof z.ZodError
          ? "schema"
          : row.status;

    // Never log provider text or arbitrary keys from malformed model output.
    if (error instanceof z.ZodError) {
      const field = rowSchema.shape.invalidField.safeParse(error.issues[0]?.path[0]);

      if (field.success && field.data) row.invalidField = field.data;
    }

    receipt = null;
  }

  if (live) {
    const finish = performance.now();
    row.extraction = (verificationStart || finish) - start + deviceMs;

    if (extractor === "ocr-flash" && row.calls?.length) row.flashMs = row.extraction - deviceMs;
    row.verification = verificationStart ? finish - verificationStart : null;
    row.ms = finish - start + deviceMs;
  }

  if (pipeline === "gemma-compact" && live && sample.ocr && sample.expected.total) {
    row.ocrHasTotal =
      !sample.ocr.failure && containsLabeledAmount(sample.ocr.lines, sample.expected.total);
  }

  return { row, receipt };
}
