import { expect, test } from "vite-plus/test";
import { toReceiptSuggestions } from "./receiptSuggestions";

const purchase = { merchant: "Corner shop", title: "Groceries" };

test.each([
  ["16.000", "IDR", "Jakarta", "16000"],
  ["16,000", "IDR", "Rp", "16000"],
  ["1.248.000", "IDR", "IDR", "1248000"],
  ["16.000", "EUR", "€", null],
  ["1,240.55", "USD", "US$", "1240.55"],
  ["1.040,04", "EUR", "€", "1040.04"],
  ["16,00", "EUR", "EUR", "16.00"],
  [" 1 000,5 ", "EUR", "€", "1000.5"],
  ["1\u00a0234\u00a0567.00", "USD", "USD", "1234567.00"],
  ["1\u202f000", "EUR", "€", "1000"],
  ["1.000,050", "IDR", "Rp", null],
  ["1.23.456", "IDR", "Rp", null],
  ["9.999.999.999.999", "IDR", "Rp", null],
  ["1,234.567", "IDR", "Rp", null],
  ["-12.40", "EUR", "€", null],
  ["€12.40", "EUR", "€", null],
  [null, "EUR", "€", null],
])("reads %s with %s evidence %s without rounding", (amount, currency, evidence, total) => {
  expect(toReceiptSuggestions({ ...purchase, amount, currency, evidence })).toMatchObject({
    total,
    currency,
    currencyEvidence: evidence,
    currencyEvidenceSource: evidence === "Jakarta" || evidence === "Rp" ? "context" : "printed",
    items: [],
  });
});

test.each([
  ["IDR", null],
  ["IDR", "USD"],
  ["USD", "€"],
  ["USD", "EUR €"],
  ["USD", "USD / CAD"],
  ["USD", "USD / cad"],
  ["USD", "all / USD"],
  ["USD", "12.40CA$"],
  ["USD", "12.40 CA$"],
  ["USD", "TOTAL: 12.40 TRY"],
  ["USD", "TOTAL: 12.40 ALL"],
  ["USD", "TOTAL: 12.40 (ALL)"],
  ["USD", "TOTAL: TRY 12.40"],
  ["USD", "TOTAL: 12,40ALL"],
  ["USD", "TOTAL: all 12,40"],
  ["USD", "CA$ Vancouver"],
  ["EUR", "USD €"],
  ["USD", "$"],
  ["JPY", "¥"],
  ["GBP", "£"],
  ["KRW", "₩"],
  ["INR", "Rs"],
  ["SEK", "kr"],
  ["USD", "12.40 kr"],
  ["USD", "Rs. 12.40"],
  ["INR", "(Rs. 1,000.00)"],
  ["SEK", "TOTAL: 12,40kr"],
  ["USD", "TOTAL: 12.40 kr"],
  ["USD", "GRAND TOTAL: 12.40 kr"],
  ["USD", "GRAND-TOTAL12.40kr"],
  ["USD", "Grand Total Rs. 12.40"],
  ["USD", "Amount due: $12.40"],
  ["USD", "Grand total: €12.40"],
  ["USD", "Rp."],
  ["ZZZ", "Berlin"],
  ["XTS", "XTS"],
  ["XXX", "XXX"],
  [null, "EUR"],
])("withholds money but keeps titles for %s with evidence %s", (currency, evidence) => {
  expect(toReceiptSuggestions({ ...purchase, amount: "12.00", currency, evidence })).toMatchObject({
    merchantName: purchase.merchant,
    titleSuggestions: [purchase.title],
    total: null,
    currency: null,
    currencyEvidence: null,
    currencyEvidenceSource: null,
    items: [],
  });
});

test.each([
  ["EUR", "EUR €"],
  ["CAD", "CA$ Vancouver"],
  ["USD", "All prices in USD"],
  ["USD", "ALL PRICES IN USD"],
  ["USD", "ALL PRICES IN USD 12.40"],
  ["USD", "USD 12.40 (all taxes included)"],
  ["USD", "USD 12.40, all taxes included"],
  ["SEK", "12.40 kr (Stockholm)"],
  ["SEK", "GRAND TOTAL: 12.40 kr (Stockholm)"],
  ["EUR", "€ 12.40"],
  ["EUR", "GRAND TOTAL: 12.40 €"],
  ["INR", "Rs. 12.40, Mumbai"],
  ["TRY", "TOTAL: 12.40 TRY"],
  ["ALL", "TOTAL: ALL 12.40"],
  ["USD", "AMERICA$"],
  ["CAD", "12.40CA$"],
])("keeps a total when all markers support %s in %s", (currency, evidence) => {
  expect(toReceiptSuggestions({ ...purchase, currency, evidence, amount: "12,40" })).toMatchObject({
    currency,
    total: "12.40",
    currencyEvidence: evidence,
  });
});
