import { describe, expect, it } from "vite-plus/test";
import { createWrappedFormatters } from "./wrappedContent.ts";

describe("createWrappedFormatters", () => {
  it("keeps 12-hour day periods for 12-hour locales", () => {
    const format = createWrappedFormatters("en-US", "EUR");

    expect(format.hour(23)).toMatch(/11\s*PM/i);
    expect(format.hour(7)).toMatch(/7\s*AM/i);
  });

  it("includes minutes for 24-hour locales so peak hours read as a time of day", () => {
    for (const locale of ["es", "es-ES", "de-DE", "fr-FR"]) {
      const format = createWrappedFormatters(locale, "EUR");

      expect(format.hour(23)).toContain(":00");
      expect(format.hour(23)).toContain("23");
    }
  });
});
