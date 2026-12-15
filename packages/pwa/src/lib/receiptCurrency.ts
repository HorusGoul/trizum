import { isCurrencyCode, type CurrencyCode } from "./money";

// Gemma may quote multiple markers or label a printed marker as context.
export function hasConflictingReceiptCurrency(currency: string | null, evidence: string | null) {
  if (!evidence) return false;

  const literal = getPrintedReceiptCurrency(evidence);

  if (literal) return literal !== currency;

  // Match whole codes and qualified dollar signs. Avoid treating ordinary words
  // like "all" or "try" in a location description as ISO codes.
  for (const [token] of evidence.matchAll(/\b[A-Za-z]{2}\$|\p{L}+|\p{Sc}/gu)) {
    if (/^[A-Za-z]{3}$/.test(token) && token !== token.toUpperCase()) continue;
    const marker = /^rp$/i.test(token) ? "IDR" : getPrintedReceiptCurrency(token);

    if (marker && marker !== currency) return true;
  }

  return false;
}

// Printed markers only: shared symbols need contextual evidence instead.
const currencyMarkers = new Map<string, CurrencyCode>([
  ["€", "EUR"],
  ["₹", "INR"],
  ["₽", "RUB"],
  ["₺", "TRY"],
  ["₴", "UAH"],
  ["₫", "VND"],
  ["฿", "THB"],
  ["US$", "USD"],
  ["CA$", "CAD"],
  ["AU$", "AUD"],
  ["NZ$", "NZD"],
  ["HK$", "HKD"],
  ["SG$", "SGD"],
]);

export function getPrintedReceiptCurrency(evidence: string): CurrencyCode | undefined {
  const marker = evidence.trim().toUpperCase();
  const code = currencyMarkers.get(marker) ?? marker;

  return isCurrencyCode(code) && code !== "XXX" && code !== "XTS" ? code : undefined;
}

/** Printed markers are checked literally; contextual evidence is independently verified against the photo. */
export function getSupportedReceiptCurrency(receipt: {
  currency: string | null;
  currencyEvidence: string | null;
  currencyEvidenceSource?: "printed" | "context" | null;
}): CurrencyCode | undefined {
  const { currency, currencyEvidence, currencyEvidenceSource } = receipt;

  if (
    !currency ||
    !isCurrencyCode(currency) ||
    currency === "XXX" ||
    currency === "XTS" ||
    !currencyEvidence
  )
    return undefined;

  if (currencyEvidenceSource === "context") return currency;

  return getPrintedReceiptCurrency(currencyEvidence) === currency ? currency : undefined;
}
