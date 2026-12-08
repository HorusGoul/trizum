// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nProvider } from "@lingui/react";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { initializeI18n } from "#src/lib/i18n.ts";
import { trackDomTimers } from "#src/lib/testing/trackDomTimers.ts";
import type { CurrencyCode } from "#src/lib/money.ts";
import { PwaUIProvider } from "./PwaUIProvider.tsx";
import { CurrencyPickerRow, PartyPresetChips } from "./PartyDetailsControls.tsx";

let root: Root;
let container: HTMLDivElement;
let clearDomTimers: () => void;

beforeEach(() => {
  clearDomTimers = trackDomTimers();
  // SAFETY: React uses this optional test-only global to check act boundaries.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  initializeI18n("en");
  clearDomTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function buttonLabels() {
  return [...container.querySelectorAll("button")].map((button) => button.textContent);
}

function findButton(name: string) {
  const button = [...document.querySelectorAll("button")].find(
    (element) => element.textContent === name,
  );

  if (!button) throw new Error(`No button named ${name}`);

  return button;
}

function getSheet() {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

async function renderCurrencyRow(value: CurrencyCode = "EUR") {
  const onChange = vi.fn<(currency: CurrencyCode) => void>();

  await act(async () =>
    root.render(
      <I18nProvider i18n={initializeI18n("en")}>
        <PwaUIProvider>
          <CurrencyPickerRow value={value} onChange={onChange} />
        </PwaUIProvider>
      </I18nProvider>,
    ),
  );

  await act(async () => findButton("CurrencyEUR (€)").click());
  await vi.waitFor(() => expect(getSheet()).not.toBeNull());

  return onChange;
}

test("follows a switch from English to Spanish", async () => {
  const i18n = initializeI18n("en");

  await act(async () =>
    root.render(
      <I18nProvider i18n={i18n}>
        <PwaUIProvider>
          <PartyPresetChips onSelect={() => undefined} />
          <CurrencyPickerRow value="USD" onChange={() => undefined} />
        </PwaUIProvider>
      </I18nProvider>,
    ),
  );

  expect(buttonLabels()).toEqual([
    "🏝️Trip",
    "🍕Dinner",
    "🏠Flatmates",
    "🚗Road trip",
    "🎉Event",
    "CurrencyUSD ($)",
  ]);

  await act(async () => i18n.activate("es"));

  expect(buttonLabels()).toEqual([
    "🏝️Viaje",
    "🍕Cena",
    "🏠Piso compartido",
    "🚗Viaje en coche",
    "🎉Evento",
    "MonedaUSD ($)",
  ]);
  expect(container.textContent).not.toContain("Currency");
});

test("picks a popular currency from the sheet and closes it", async () => {
  const onChange = await renderCurrencyRow();
  const sheet = getSheet()!;

  expect(sheet.textContent).toContain("Currency");
  expect(findButton("EUR").getAttribute("aria-pressed")).toBe("true");
  expect(findButton("USD").getAttribute("aria-pressed")).toBe("false");

  await act(async () => findButton("USD").click());

  expect(onChange).toHaveBeenCalledExactlyOnceWith("USD");
  await vi.waitFor(() => expect(getSheet()).toBeNull());
});

test("searches every currency by code, name, or symbol", async () => {
  const onChange = await renderCurrencyRow();
  const search = document.querySelector<HTMLInputElement>('input[type="search"]')!;

  expect(search.getAttribute("aria-label")).toBe("Search currencies");

  const options = () =>
    [...document.querySelectorAll('[role="option"]')].map(
      (option) => option.querySelector(".font-semibold:not([aria-hidden])")?.textContent,
    );

  expect(options().length).toBeGreaterThan(100);
  expect(document.querySelector('[role="option"][aria-selected="true"]')?.textContent).toContain(
    "Euro",
  );

  await act(async () => {
    // SAFETY: React listens to the native value setter; HTMLInputElement always defines it.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "peso");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });

  expect(options()).toContain("MXN");
  expect(options()).not.toContain("EUR");

  const peso = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((option) =>
    option.textContent?.includes("Argentine Peso"),
  )!;

  await act(async () => {
    peso.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
    peso.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "mouse" }));
    peso.click();
  });

  expect(onChange).toHaveBeenCalledExactlyOnceWith("ARS");
  await vi.waitFor(() => expect(getSheet()).toBeNull());
});

test("names the currencies in the language the app switches to", async () => {
  const i18n = initializeI18n("en");

  await act(async () =>
    root.render(
      <I18nProvider i18n={i18n}>
        <PwaUIProvider>
          <CurrencyPickerRow value="USD" onChange={() => undefined} />
        </PwaUIProvider>
      </I18nProvider>,
    ),
  );

  await act(async () => findButton("CurrencyUSD ($)").click());
  await vi.waitFor(() => expect(getSheet()).not.toBeNull());

  const selectedOption = () =>
    document.querySelector('[role="option"][aria-selected="true"]')?.textContent;

  expect(selectedOption()).toContain("US Dollar");

  await act(async () => i18n.activate("es"));

  expect(getSheet()!.querySelector("h2, [slot='title']")?.textContent ?? "").toContain("Moneda");
  expect(selectedOption()).toContain("dólar estadounidense");
});

test("closes the sheet when the current currency is picked again", async () => {
  const onChange = await renderCurrencyRow();

  const euro = () => document.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')!;

  await act(async () => {
    euro().focus();
    euro().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    euro().dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
  });

  await vi.waitFor(() => expect(getSheet()).toBeNull());
  expect(onChange).not.toHaveBeenCalled();

  await act(async () => findButton("CurrencyEUR (€)").click());
  await vi.waitFor(() => expect(getSheet()).not.toBeNull());

  await act(async () => {
    const option = euro();

    option.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
    option.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerType: "mouse" }));
    option.click();
  });

  await vi.waitFor(() => expect(getSheet()).toBeNull());
  expect(onChange).not.toHaveBeenCalled();
});
