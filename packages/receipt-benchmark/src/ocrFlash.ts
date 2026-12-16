import type { Receipt } from "../../pwa/src/lib/api/receiptContract";
import { getPrintedReceiptCurrency } from "../../pwa/src/lib/receiptCurrency";
import { printedTotal, textResult } from "./clairic";
import { readRows, type ReceiptLine } from "./ocr";
import type { Transport } from "./transport";

const fields = {
  total: {
    type: "text",
    instructions:
      "Copy the exact final total amount of the full bill including all taxes and discounts. Return just the number as printed, keeping all digits and separators. Exclude the label, currency, subtotal, tax alone, cash tendered, change and tip suggestions. Return null if ambiguous.",
  },
  merchant: { type: "text", instructions: "Copy the printed store or restaurant name only." },
} as const;

export interface OcrFlashInput {
  model: "clairic-flash";
  state: string;
  fields: typeof fields;
}

// Require an exact, complete OCR number. Accept a marker only immediately
// beside that occurrence. A suffix of a longer price cannot be a new price.
function matchAmount(state: string, value: string) {
  const numeric = /^(?:[^\s\d.,]{1,3}\s*)?(\d[\d., ]*?)(?:\s*[^\s\d.,]{1,3})?$/.exec(value)?.[1];

  if (!numeric) return;
  const amount = printedTotal(numeric, "");

  if (!amount || Number(amount) <= 0) return;
  const markers = new Map<string, string>();
  let found = false;

  for (const match of state.matchAll(/\d+(?:(?:[.,]\d+)|(?: \d{3}\b))*/g)) {
    if (match[0] !== numeric) continue;
    const before = state.slice(0, match.index);
    const after = state.slice(match.index + numeric.length);

    if (
      /[-−(] *(?:[\p{L}\p{Sc}]{1,3}\.?)? *$/u.test(before) ||
      /^ *(?:[\p{L}\p{Sc}]{1,3}\.?)? *[-−)]/u.test(after)
    )
      continue;
    found = true;
    const prefix = /(?:^|[\s:])([^\s\d.,]{1,3}) *$/u.exec(before)?.[1];
    const suffix = /^ *([^\s\d.,]{1,3})(?:$|\s)/u.exec(after)?.[1];

    for (const marker of [prefix, suffix]) {
      if (!marker) continue;
      const code = getPrintedReceiptCurrency(marker);

      if (code) markers.set(code, marker);
    }
  }

  if (!found) return;

  return { amount, marker: markers.size === 1 ? markers.values().next().value : undefined };
}

export async function extractOcrFlash(lines: ReceiptLine[], call: Transport) {
  const state = readRows(lines).join("\n");

  const receipt: Receipt = {
    merchantName: null,
    titleSuggestions: [],
    currency: null,
    currencyEvidence: null,
    currencyEvidenceSource: null,
    items: [],
    total: null,
  };

  if (!state) return { receipt, raw: null };

  const result = textResult.parse(
    await call(
      "@cf/cloudflare/clairic-flash",
      { model: "clairic-flash", state, fields },
      AbortSignal.timeout(4000),
    ),
  );

  const { merchant, total } = result.answers;

  if (result.truncated) return { receipt, raw: null };

  if (
    merchant.valid &&
    merchant.complete &&
    merchant.value &&
    merchant.value.length <= 200 &&
    state.includes(merchant.value)
  )
    receipt.merchantName = merchant.value;

  const match =
    total.valid && total.complete && total.value ? matchAmount(state, total.value) : undefined;

  const currency = match?.marker && getPrintedReceiptCurrency(match.marker);

  if (match?.marker && currency) {
    receipt.total = match.amount;
    receipt.currency = currency;
    receipt.currencyEvidence = match.marker;
    receipt.currencyEvidenceSource = "printed";
  }

  return { receipt, raw: match?.amount ?? null };
}
