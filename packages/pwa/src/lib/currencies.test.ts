import { describe, expect, test } from "vite-plus/test";
import { getCurrencyForLocale, getDefaultCurrencyCode } from "./currencies.ts";

describe("getCurrencyForLocale", () => {
  test.each([
    ["en-US", "USD"],
    ["en_US", "USD"],
    ["en-GB", "GBP"],
    ["es-MX", "MXN"],
    ["es-ES", "EUR"],
    ["de-CH", "CHF"],
    ["en-CA", "CAD"],
    ["zh-Hant-TW", "TWD"],
    ["ja", "JPY"],
    ["ja-JP", "JPY"],
    ["en", undefined],
    // Extension subtags are not regions: `ca` here is the calendar, not Canada.
    ["en-u-ca-gregory", undefined],
    ["es-u-nu-latn", undefined],
    ["ja-u-ca-japanese", "JPY"],
    ["", undefined],
    ["not a locale", undefined],
  ])("guesses %s as %s", (locale, currency) => {
    expect(getCurrencyForLocale(locale)).toBe(currency);
  });
});

describe("getDefaultCurrencyCode", () => {
  test("uses the first preferred locale that names a currency", () => {
    expect(getDefaultCurrencyCode(["en-u-ca-gregory", "en-GB"])).toBe("GBP");
    expect(getDefaultCurrencyCode(["en", "en-US"])).toBe("USD");
    expect(getDefaultCurrencyCode(["de-DE", "en-US"])).toBe("EUR");
    expect(getDefaultCurrencyCode(["invalid tag", "es-MX"])).toBe("MXN");
  });

  test("falls back to EUR when no locale names a currency", () => {
    expect(getDefaultCurrencyCode(["en"])).toBe("EUR");
    expect(getDefaultCurrencyCode(["en-u-ca-gregory"])).toBe("EUR");
    expect(getDefaultCurrencyCode([])).toBe("EUR");
  });
});
