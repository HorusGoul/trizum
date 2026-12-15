// @vitest-environment jsdom

import { describe, expect, test } from "vite-plus/test";
import { initializeI18n } from "#src/lib/i18n.ts";
import { CURRENCY_CODES } from "#src/lib/money.ts";
import { checkReceiptCurrencyEvidence } from "./receiptCurrency";
import {
  FALLBACK_CURRENCY_CODE,
  getCurrencyForLocale,
  getCurrencyOptions,
  getDefaultCurrencyCode,
  getNameAfterPreset,
  getPartyPresets,
} from "./currencies.ts";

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
    // An explicit region without a known currency is not read as the language's country.
    ["ro-RO", "RON"],
    ["ro", "RON"],
    ["ro-MD", undefined],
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

  test("skips a locale whose explicit region has no known currency", () => {
    expect(getDefaultCurrencyCode(["ro-MD", "en-GB"])).toBe("GBP");
    expect(getDefaultCurrencyCode(["ro-MD"])).toBe(FALLBACK_CURRENCY_CODE);
  });

  test("falls back to EUR when no locale names a currency", () => {
    expect(getDefaultCurrencyCode(["en"])).toBe("EUR");
    expect(getDefaultCurrencyCode(["en-u-ca-gregory"])).toBe("EUR");
    expect(getDefaultCurrencyCode([])).toBe("EUR");
  });
});

describe("getNameAfterPreset", () => {
  const i18n = initializeI18n("en");
  const [trip, dinner] = getPartyPresets((message) => i18n._(message));

  test("fills a blank name", () => {
    expect(getNameAfterPreset("  ", trip!, false)).toBe(trip!.name);
  });

  test("replaces a name an earlier preset filled in", () => {
    expect(getNameAfterPreset(trip!.name, dinner!, true)).toBe(dinner!.name);
  });

  test("keeps a typed name, even one that matches a preset", () => {
    expect(getNameAfterPreset("Lisbon", trip!, false)).toBe("Lisbon");
    expect(getNameAfterPreset(dinner!.name, trip!, false)).toBe(dinner!.name);
  });
});

describe("getCurrencyOptions", () => {
  initializeI18n("en");

  const qualifiedDollars = getCurrencyOptions().filter(
    ({ symbol }) => symbol.includes("$") && symbol !== "$",
  );

  test.each(qualifiedDollars)(
    "distinguishes the qualified dollar symbol $symbol for $id from USD",
    ({ id, symbol }) => {
      expect(checkReceiptCurrencyEvidence(id, `${id} ${symbol}12.40`)).toBe("supported");
      expect(checkReceiptCurrencyEvidence("USD", `US$5 / ${symbol}12.40`)).toBe("conflict");
    },
  );

  test("offers every supported currency exactly once", () => {
    const ids = getCurrencyOptions().map((option) => option.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...CURRENCY_CODES].sort());
  });

  test("names currencies in the given language", () => {
    initializeI18n("en");

    const name = (locale: string | undefined, code: string) =>
      getCurrencyOptions(locale).find((option) => option.id === code)?.name;

    expect(name("en", "USD")).toBe("US Dollar");
    expect(name("es", "USD")).toBe("dólar estadounidense");
    // Without a locale, the built-in names are used.
    expect(name(undefined, "USD")).toBe("US Dollar");
  });
});
