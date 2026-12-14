import { dinero, toDecimal } from "dinero.js";
import { getDisplayDineroCurrency, type CurrencyCode } from "./money.ts";

export function formatCurrencyAmount(
  amount: number,
  currency: CurrencyCode,
  format: "$0.00" | "0.00",
) {
  const money = dinero({ amount, currency: getDisplayDineroCurrency(currency), scale: 2 });

  return toDecimal(money, ({ value, currency }) => {
    const numericValue = Number(value);

    if (format === "0.00") {
      return numericValue.toLocaleString("es-ES", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }

    return numericValue.toLocaleString("es-ES", {
      style: "currency",
      currency: currency.code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  });
}
