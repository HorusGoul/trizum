import { isCurrencyCode, type CurrencyCode } from "./money";

// Prices, a total label and shared abbreviations cannot establish a location.
export function hasReceiptCurrencyContext(evidence: string | null) {
  const words = evidence?.match(/[\p{L}\p{M}]+/gu) ?? [];

  return words.some((word) => !/^(kr|rs|total)$/i.test(word));
}

// Gemma may quote multiple markers or label a printed marker as context.
export function hasConflictingReceiptCurrency(currency: string | null, evidence: string | null) {
  if (!evidence) return false;

  // A note in parentheses starts a new phrase even when it follows a price.
  for (const part of evidence.split(/[/,;|\p{Ps}\p{Pe}\r\n]/u)) {
    // Consume entire words so CA$ matches after a price but never inside AMERICA$.
    const tokens = part.match(/[A-Za-z]{2}\$|[\p{L}\p{M}]+|\p{Sc}|\p{Nd}+/gu) ?? [];

    const markers = tokens.map((token) => {
      if (/\p{Nd}/u.test(token)) return "number";

      return /^rp$/i.test(token) ? "IDR" : getPrintedReceiptCurrency(token);
    });

    // ALL and TRY can be ordinary words in prose. A neighboring price or
    // a list of markers makes them currency codes even on a labeled line.
    const hasProse = markers.includes(undefined);

    for (const [index, marker] of markers.entries()) {
      if (marker === "number") continue;

      if (hasProse && (marker === "ALL" || marker === "TRY")) {
        const besidePrice = markers[index - 1] === "number" || markers[index + 1] === "number";

        if (!besidePrice) continue;
      }

      if (marker && marker !== currency) return true;
    }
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
