import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { describe, expect, test } from "vite-plus/test";
import { renderToStaticMarkup } from "react-dom/server";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import { CurrencyText, type CurrencyTextProps } from "./CurrencyText.tsx";

function renderAmount(locale: string, props: CurrencyTextProps) {
  const i18n = setupI18n({ locale, messages: { [locale]: {} } });

  return renderToStaticMarkup(
    <I18nProvider i18n={i18n}>
      <CurrencyText {...props} />
    </I18nProvider>,
  );
}

describe("CurrencyText", () => {
  test.each([
    ["es", "EUR", 1234, "12,34\u00A0€"],
    ["en", "EUR", 1234, "€12.34"],
    ["en", "USD", -1234567, "-$12,345.67"],
    ["es", "USD", -1234567, "-12.345,67\u00A0US$"],
  ] as const)("formats %s %s amounts", (locale, currency, amount, expected) => {
    expect(renderAmount(locale, { amount, currency })).toContain(expected);
  });

  test("falls back to English before a locale is active", () => {
    expect(formatCurrencyAmount(8000, "USD", "$0.00", "")).toBe("$80.00");
  });

  test.each([
    ["en", "12.34"],
    ["es", "12,34"],
  ])("formats %s amounts without a currency symbol", (locale, expected) => {
    const markup = renderAmount(locale, { amount: 1234, currency: "EUR", format: "0.00" });

    expect(markup).toContain(expected);
    expect(markup).not.toContain("€");
  });

  test("formats currencies with non-decimal Dinero metadata as app decimal amounts", () => {
    const markup = renderAmount("en", { amount: 1234, currency: "MGA" });

    expect(markup).toContain("12.34");
    expect(markup).toContain("MGA");
  });
});
