import { z } from "zod";
import { getPrintedReceiptCurrency } from "../../pwa/src/lib/receiptCurrency";

const receiptCandidateSchema = z.strictObject({
  merchantName: z
    .string()
    .trim()
    .min(2)
    .max(50)
    .regex(/^[\p{L}\p{M}\p{N} &'’.,()+-]+$/u),
  total: z
    .string()
    .regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{2})?$/)
    .refine((value) => /[1-9]/.test(value)),
  currencyEvidence: z.string().trim().min(1).max(3),
});

export type ReceiptCandidate = z.infer<typeof receiptCandidateSchema>;

export interface ReceiptLine {
  text: string;
  // Left edge and vertical center in normalized top-left image coordinates.
  x: number;
  y: number;
  height: number;
}

export function readRows(lines: ReceiptLine[]) {
  const rows: ReceiptLine[][] = [];

  for (const line of [...lines].sort((a, b) => a.y - b.y)) {
    if (!line.text.trim()) continue;

    const row = rows.at(-1);
    const anchor = row?.[0];

    // Compare with a fixed anchor so a tilted row cannot absorb the next row.
    if (row && anchor && line.y - anchor.y <= Math.min(line.height, anchor.height) * 0.5) {
      row.push(line);
    } else {
      rows.push([line]);
    }
  }

  return rows.map((row) =>
    row
      .sort((a, b) => a.x - b.x)
      .map(({ text }) => text.trim())
      .join(" ")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

function decimalAmount(amount: string) {
  // A single separator followed by three digits can be grouping or precision.
  if (/^\d+(?:[,.]\d{2})?$/.test(amount)) return amount.replace(",", ".");

  if (/^\d{1,3}(?:,\d{3})+\.\d{2}$/.test(amount)) return amount.replaceAll(",", "");

  if (/^\d{1,3}(?:\.\d{3})+,\d{2}$/.test(amount))
    return amount.replaceAll(".", "").replace(",", ".");

  return undefined;
}

const totalLabel =
  /^(?:grand total|total(?: a pagar| due| paid| ttc)?|importe total|amount due)\b\s*:?\s*/i;

// Even a clear-looking "amount due" can be a balance or card conversion.
const paymentAdjustment =
  /\b(?:partial payment|deposit paid|previous balance|balance remaining|currency conversion|exchange rate|pago parcial|anticipo|saldo pendiente|tipo de cambio)\b/i;

const genericHeader =
  /^(?:receipt|invoice|ticket|factura|recibo|welcome|thank you|customer copy|copia|tel|date|fecha|order|vat|nif|cif|subtotal|total)\b/i;

export function parseReceiptLines(lines: ReceiptLine[]): ReceiptCandidate | undefined {
  const [merchantName, ...rows] = readRows(lines);

  if (
    !merchantName ||
    !/\p{L}{2}/u.test(merchantName) ||
    /\d{4}/.test(merchantName) ||
    genericHeader.test(merchantName)
  )
    return undefined;

  let candidate: ReceiptCandidate | undefined;

  for (const row of rows) {
    if (paymentAdjustment.test(row)) return undefined;

    if (!totalLabel.test(row)) continue;

    // Only accept one explicit final amount with a marker on the same row.
    const match = /^(\D{1,3}?)?\s*(\d[\d.,]*)\s*(\D{1,3})?$/.exec(row.replace(totalLabel, ""));

    if (!match || candidate || (match[1] && match[3])) return undefined;

    const currencyEvidence = (match[1] ?? match[3])?.trim();

    if (!currencyEvidence || !getPrintedReceiptCurrency(currencyEvidence)) return undefined;

    const result = receiptCandidateSchema.safeParse({
      merchantName,
      total: decimalAmount(match[2]),
      currencyEvidence,
    });

    if (!result.success) return undefined;
    candidate = result.data;
  }

  return candidate;
}
