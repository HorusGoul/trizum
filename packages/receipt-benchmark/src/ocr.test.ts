import { expect, test } from "vite-plus/test";
import { parseReceiptLines } from "./ocr";

function line(text: string, y: number, x = 0.1) {
  return { text, x, y, height: 0.03 };
}

const merchant = line("Café del Sol", 0.08);

test("joins columns by center and horizontal position regardless of recognition order", () => {
  expect(
    parseReceiptLines([
      line("€", 0.504, 0.9),
      line("1.234,50", 0.49, 0.6),
      line("TOTAL A PAGAR:", 0.5),
      line("Subtotal 1.100,00 €", 0.45),
      merchant,
      line("IVA 134,50 €", 0.41),
      line("Efectivo 1.250,00 €", 0.56),
      line("Cambio 15,50 €", 0.61),
    ]),
  ).toEqual({ merchantName: "Café del Sol", total: "1234.50", currencyEvidence: "€" });
});

test.each([
  ["GRAND TOTAL US$1,234.56", "1234.56", "US$"],
  ["Total: 12,00€", "12.00", "€"],
  ["Total TTC EUR 0,01", "0.01", "EUR"],
  ["Amount Due 450 JPY", "450", "JPY"],
  ["IMPORTE TOTAL 123.45 CAD", "123.45", "CAD"],
])(
  "normalizes explicit amounts without floating point conversion: %s",
  (text, total, currencyEvidence) => {
    expect(parseReceiptLines([merchant, line(text, 0.6)])).toEqual({
      merchantName: merchant.text,
      total,
      currencyEvidence,
    });
  },
);

test.each([
  "Subtotal €12.34",
  "Total tax €12.34",
  "Total savings €12.34",
  "Total IVA €12.34",
  "Total cash €12.34",
  "Change €12.34",
  "Tip €12.34",
  "Balance due €12.34",
  "Total -12.34 €",
  "Total 0.00 €",
  "Total 1.234 €",
  "Total 12,34.00 €",
  "Total 1.20 1.50 €",
  "Total €12.34 USD",
  "Total 12.34",
  "Total $12.34",
  "Total ¥12.34",
  "Total 12.34 XXX",
  "Total 12.34 ZZZ",
  "Total 1234567890123.00 EUR",
])("defers ambiguous evidence or non-final amounts: %s", (text) => {
  expect(parseReceiptLines([merchant, line(text, 0.6)])).toBeUndefined();
});

test.each(["Deposit paid €5.00", "Pago parcial 5,00 €", "Exchange rate 1.15"])(
  "defers potential balances or conversions with %s",
  (adjustment) => {
    expect(
      parseReceiptLines([merchant, line(adjustment, 0.4), line("Amount due €12.34", 0.5)]),
    ).toBeUndefined();
  },
);

test("does not borrow a currency or price from another row, or choose between totals", () => {
  expect(parseReceiptLines([merchant, line("TOTAL", 0.5), line("€12.34", 0.54)])).toBeUndefined();
  expect(parseReceiptLines([merchant, line("EUR", 0.4), line("TOTAL 12.34", 0.5)])).toBeUndefined();
  expect(
    parseReceiptLines([merchant, line("TOTAL €12.34", 0.5), line("TOTAL US$15.50", 0.6)]),
  ).toBeUndefined();
});

test.each(["", "Receipt", "Tel 123456789", "example@company.org", "123.00", "X".repeat(51)])(
  "requires a plausible merchant header: %s",
  (text) => {
    expect(parseReceiptLines([line(text, 0.1), line("TOTAL €12.34", 0.5)])).toBeUndefined();
  },
);
