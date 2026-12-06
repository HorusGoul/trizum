import { i18n } from "@lingui/core";
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";

const SYMBOLS = {
  single: ["🎉", "👍🏽", "🇪🇸", "👨‍👩‍👧‍👦"],
  multiple: ["🎉🎉", "👍🏽👍", "🎉a"],
  notEmoji: ["a", ""],
};

async function loadValidatePartySymbol() {
  vi.resetModules();
  const { validatePartySymbol } = await import("./validation.ts");

  return validatePartySymbol;
}

describe.each([
  { name: "with Intl.Segmenter", removeSegmenter: false },
  { name: "without Intl.Segmenter", removeSegmenter: true },
])("validatePartySymbol $name", ({ removeSegmenter }) => {
  beforeEach(() => {
    i18n.load("en", {});
    i18n.activate("en");

    if (removeSegmenter) {
      vi.stubGlobal("Intl", { ...Intl, Segmenter: undefined });
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("accepts one emoji, including compound emoji", async () => {
    const validatePartySymbol = await loadValidatePartySymbol();

    for (const symbol of SYMBOLS.single) {
      expect(validatePartySymbol(symbol)).toBeNull();
    }
  });

  test("rejects more than one symbol", async () => {
    const validatePartySymbol = await loadValidatePartySymbol();

    for (const symbol of SYMBOLS.multiple) {
      expect(validatePartySymbol(symbol)).toBe("Symbol must be only one emoji");
    }
  });

  test("rejects text without emoji", async () => {
    const validatePartySymbol = await loadValidatePartySymbol();

    for (const symbol of SYMBOLS.notEmoji) {
      expect(validatePartySymbol(symbol)).toBe("Symbol must contain only emojis");
    }
  });
});
