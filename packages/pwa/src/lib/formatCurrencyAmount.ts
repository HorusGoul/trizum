import { i18n } from "@lingui/core";
import { dinero, toDecimal } from "dinero.js";
import { DEFAULT_LOCALE } from "./locales.ts";
import { getDisplayDineroCurrency, type CurrencyCode } from "./money.ts";

export function formatCurrencyAmount(
  amount: number,
  currency: CurrencyCode,
  format: "$0.00" | "0.00",
  locale = i18n.locale,
) {
  const money = dinero({ amount, currency: getDisplayDineroCurrency(currency), scale: 2 });

  return toDecimal(money, ({ value, currency }) =>
    Number(value).toLocaleString(locale || DEFAULT_LOCALE, {
      style: format === "0.00" ? "decimal" : "currency",
      currency: currency.code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
  );
}
