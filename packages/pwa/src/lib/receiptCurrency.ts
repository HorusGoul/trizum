import { isCurrencyCode, type CurrencyCode } from "./money";

// Amount labels and shared abbreviations are not location clues.
const amountLabel =
  /\b(?:(?:grand|final|net|gross|sub)\s+)?(?:total|subtotal|amount|balance)(?:\s+(?:due|paid|payable|to pay|a pagar))?\b/gi;

// Shared markers can rule a currency out, but cannot establish it on their own.
const sharedMarkers = new Map<string, readonly CurrencyCode[]>([
  [
    "$",
    [
      "ARS",
      "AUD",
      "BBD",
      "BMD",
      "BND",
      "BSD",
      "BZD",
      "CAD",
      "CLP",
      "COP",
      "CUC",
      "CUP",
      "DOP",
      "FJD",
      "GYD",
      "HKD",
      "JMD",
      "KYD",
      "LRD",
      "MXN",
      "NAD",
      "NZD",
      "SBD",
      "SGD",
      "SRD",
      "TTD",
      "TWD",
      "USD",
      "UYU",
      "XCD",
      "ZWL",
    ],
  ],
  ["¥", ["CNY", "JPY"]],
  ["£", ["EGP", "FKP", "GBP", "GIP", "LBP", "SDG", "SHP", "SSP", "SYP"]],
  ["₩", ["KPW", "KRW"]],
  ["KR", ["DKK", "ISK", "NOK", "SEK"]],
  ["RS", ["INR", "LKR", "MUR", "NPR", "PKR", "SCR"]],
]);

// Gemma may quote multiple markers or label a printed marker as context.
export function checkReceiptCurrencyEvidence(currency: string | null, evidence: string | null) {
  if (!evidence) return "insufficient";

  let hasMatchingMarker = false;

  // A note in parentheses starts a new phrase even when it follows a price.
  for (const part of evidence.normalize("NFKC").split(/[/,;|\p{Ps}\p{Pe}\r\n]/u)) {
    // Consume entire words so CA$ matches after a price but never inside AMERICA$.
    const tokens = part.match(/[A-Za-z]{1,2}\$|[\p{L}\p{M}]+|\p{Sc}|\p{Nd}+/gu) ?? [];

    const markers = tokens.map((token) => {
      if (/\p{Nd}/u.test(token)) return "number";

      return /^rp$/i.test(token) ? "IDR" : getPrintedReceiptCurrency(token);
    });

    // ALL and TRY can be ordinary words in prose. A neighboring price or
    // a list of markers makes them currency codes even on a labeled line.
    const hasProse = markers.includes(undefined);

    for (const [index, marker] of markers.entries()) {
      if (marker === "number") continue;

      const besidePrice = markers[index - 1] === "number" || markers[index + 1] === "number";

      if (!marker) {
        const token = tokens[index].toUpperCase();

        const shared =
          sharedMarkers.get(token) ?? (token.endsWith("$") ? sharedMarkers.get("$") : undefined);

        // A two-letter abbreviation may also be part of an address.
        if (!besidePrice && (token === "KR" || token === "RS")) continue;

        if (shared && currency && !shared.some((code) => code === currency)) return "conflict";

        continue;
      }

      if (hasProse && !besidePrice && (marker === "ALL" || marker === "TRY")) continue;

      if (marker !== currency) return "conflict";
      hasMatchingMarker = true;
    }
  }

  if (hasMatchingMarker) return "supported";

  const clues = evidence
    .replace(/[^\p{L}\p{M}]+/gu, " ")
    .replace(amountLabel, " ")
    .replace(/\b(?:kr|rs)\b/gi, " ");

  return /\p{L}/u.test(clues) ? "supported" : "insufficient";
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
  ["R$", "BRL"],
  ["A$", "AUD"],
  ["S$", "SGD"],
  ["MX$", "MXN"],
  ["NT$", "TWD"],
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
