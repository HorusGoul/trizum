import type { Receipt } from "../../pwa/src/lib/api/receiptContract";
import { getDineroCurrency } from "../../pwa/src/lib/money";
import {
  getPrintedReceiptCurrency,
  getSupportedReceiptCurrency,
} from "../../pwa/src/lib/receiptCurrency";
import { readRows, type ReceiptLine } from "./ocr";
import { compactAmount } from "./compact";

function marker(text: string) {
  return /^rp\.?$/i.test(text) ? "IDR" : getPrintedReceiptCurrency(text);
}

function withhold(receipt: Receipt): Receipt {
  return {
    ...receipt,
    total: null,
    currency: null,
    currencyEvidence: null,
    currencyEvidenceSource: null,
  };
}

function validAmount(receipt: Receipt) {
  const code = getSupportedReceiptCurrency(receipt);

  if (!code || !receipt.total || !/[1-9]/.test(receipt.total)) return false;
  const fraction = receipt.total.split(".")[1] ?? "";

  return !/[1-9]/.test(fraction.slice(getDineroCurrency(code).exponent));
}

// No image cross-check. The predicted marker must stand on its own.
export function checkMarker(receipt: Receipt) {
  return validAmount(receipt) && marker(receipt.currencyEvidence ?? "") === receipt.currency
    ? receipt
    : withhold(receipt);
}

function canonical(total: string) {
  return total.includes(".") ? total.replace(/0+$/, "").replace(/\.$/, "") : total;
}

function* prices(lines: ReceiptLine[], allowThousands: boolean) {
  for (const row of readRows(lines)) {
    for (const match of row.matchAll(/\d+(?:(?:[.,]\d+)|(?: \d{3}\b))*/g)) {
      const printed = compactAmount(match[0], allowThousands);

      if (!printed) continue;
      const before = row.slice(0, match.index);
      const after = row.slice(match.index + match[0].length);

      if (
        /[-−(]\s*(?:[\p{L}\p{Sc}]{1,3}\.?)?\s*$/u.test(before) ||
        /^\s*(?:[\p{L}\p{Sc}]{1,3}\.?)?\s*[-−)%]/u.test(after)
      )
        continue;
      const prefix = /(?:^|[\s:])([\p{L}\p{Sc}]{1,3}\.?) *$/u.exec(before)?.[1];
      const suffix = /^ *([\p{L}\p{Sc}]{1,3}\.?)($|\s)/u.exec(after)?.[1];

      if ((/[.,]$/.test(before) && !/^rp\.$/i.test(prefix ?? "")) || /^[.,]\d/.test(after))
        continue;

      if (/\p{L}$/u.test(before) && !marker(prefix ?? "")) continue;

      if (/^\p{L}/u.test(after) && !marker(suffix ?? "")) continue;
      yield { number: canonical(printed), prefix, suffix };
    }
  }
}

// Label-only diagnostic. Permit groups of three in the transcription
// regardless of predicted currency. Never feed this result into a candidate.
export function containsLabeledAmount(lines: ReceiptLine[], total: string) {
  const target = canonical(total);

  for (const price of prices(lines, true)) {
    if (price.number === target) return true;
  }

  return false;
}

// Match a complete positive price, never a substring or the magnitude of
// a negative number. An occurrence alone cannot prove it was the final bill.
export function checkPrintedAmount(receipt: Receipt, lines: ReceiptLine[]) {
  const rejected = withhold(receipt);
  const code = getSupportedReceiptCurrency(receipt);

  if (!code || !validAmount(receipt) || !receipt.total) return { amount: rejected, both: rejected };

  const predicted = marker(receipt.currencyEvidence ?? "");

  if (predicted && predicted !== code) return { amount: rejected, both: rejected };

  const target = canonical(receipt.total);
  const markers = new Set<string>();
  let found = false;

  for (const { number, prefix, suffix } of prices(lines, code === "IDR")) {
    if (number !== target) continue;
    found = true;

    for (const token of [prefix, suffix]) {
      const observed = token && marker(token);

      if (observed) markers.add(observed);
    }
  }

  if (!found || markers.size > 1 || (markers.size && !markers.has(code)))
    return { amount: rejected, both: rejected };

  return { amount: receipt, both: markers.has(code) ? receipt : rejected };
}
