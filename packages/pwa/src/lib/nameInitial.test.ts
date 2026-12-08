import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { getNameInitial } from "./nameInitial.ts";

describe("getNameInitial", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const cases = [
    ["  ana ", "A"],
    ["élodie", "É"],
    ["🇪🇸 Spain trip", "🇪🇸"],
    ["👩‍👩‍👧 family", "👩‍👩‍👧"],
    ["👍🏽 thumbs", "👍🏽"],
    ["❤️ love", "❤️"],
    ["श्रुति", "श्रु"],
    ["श्-अ", "श्"],
    ["   ", ""],
  ] as const;

  test.each(cases)("reads %j as %j", (name, initial) => {
    expect(getNameInitial(name)).toBe(initial);
  });

  test.each(cases)("reads %j as %j without Intl.Segmenter", (name, initial) => {
    vi.stubGlobal("Intl", { ...Intl, Segmenter: undefined });

    expect(getNameInitial(name)).toBe(initial);
  });
});
