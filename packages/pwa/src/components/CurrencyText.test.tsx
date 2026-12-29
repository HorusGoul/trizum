import { i18n } from "@lingui/core";
import { describe, expect, test, vi } from "vite-plus/test";
import { renderToStaticMarkup } from "react-dom/server";
import { CurrencyText } from "./CurrencyText.tsx";

describe("CurrencyText", () => {
  test.each([
    ["es", "EUR", 1234, "12,34\u00A0€"],
    ["en", "EUR", 1234, "€12.34"],
    ["en", "USD", -1234567, "-$12,345.67"],
    ["es", "USD", -1234567, "-12.345,67\u00A0US$"],
    ["", "USD", 8000, "$80.00"],
  ] as const)("formats %s %s amounts", (locale, currency, amount, expected) => {
    using _locale = vi.spyOn(i18n, "locale", "get").mockReturnValue(locale);
    const markup = renderToStaticMarkup(<CurrencyText amount={amount} currency={currency} />);
    expect(markup).toContain(expected);
  });

  test.each([
    ["en", "12.34"],
    ["es", "12,34"],
  ])("formats %s amounts without a currency symbol", (locale, expected) => {
    using _locale = vi.spyOn(i18n, "locale", "get").mockReturnValue(locale);

    const markup = renderToStaticMarkup(
      <CurrencyText amount={1234} currency="EUR" format="0.00" />,
    );

    expect(markup).toContain(expected);
    expect(markup).not.toContain("€");
  });

  test("formats currencies with non-decimal Dinero metadata as app decimal amounts", () => {
    const markup = renderToStaticMarkup(<CurrencyText amount={1234} currency="MGA" />);

    expect(markup).toContain("12.34");
    expect(markup).toContain("MGA");
  });
});
