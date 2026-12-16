// @vitest-environment jsdom

import { I18nProvider } from "@lingui/react";
import { useForm } from "@tanstack/react-form";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { initializeI18n } from "#src/lib/i18n.ts";
import { PartySettingsDetailsFields } from "./PartySettingsDetailsFields.tsx";

function Details() {
  const form = useForm({ defaultValues: { name: "Trip", symbol: "🏝️", description: "" } });

  return <PartySettingsDetailsFields form={form} currency="USD" />;
}

test("shows the fixed party currency with its name in the app language", () => {
  const i18n = initializeI18n("en");

  function renderCurrency() {
    const html = renderToStaticMarkup(
      <I18nProvider i18n={i18n}>
        <Details />
      </I18nProvider>,
    );

    return new DOMParser().parseFromString(html, "text/html").querySelector("dl")!;
  }

  const english = renderCurrency();
  expect(english.querySelector("dt")?.textContent).toBe("Currency");
  expect(english.textContent).toContain("USD");
  expect(english.textContent).toContain("US Dollar");
  expect(english.textContent).toContain("Currency can't be changed after the party is created.");
  expect(english.querySelector("input, select, button, [role='combobox']")).toBeNull();

  i18n.activate("es");
  const spanish = renderCurrency();
  expect(spanish.textContent).toContain("USD");
  expect(spanish.textContent).toContain("dólar estadounidense");
  i18n.activate("en");
});
