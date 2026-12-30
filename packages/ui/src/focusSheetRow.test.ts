// @vitest-environment jsdom

import { afterEach, expect, test, vi } from "vite-plus/test";
import { focusSheetRow } from "./focusSheetRow.js";

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

function openHiddenSheet() {
  vi.useFakeTimers();
  const sheet = document.createElement("div");
  sheet.style.visibility = "hidden";
  sheet.innerHTML = `
    <button role="option">Name</button>
    <button role="option" aria-selected="true">Balance</button>
  `;
  document.body.append(sheet);
  const close = focusSheetRow(sheet);
  vi.advanceTimersByTime(2000);
  expect(document.activeElement).toBe(document.body);

  return { sheet, close };
}

test("a slow sheet entrance still focuses the selected option once visible", () => {
  const { sheet } = openHiddenSheet();
  sheet.style.visibility = "visible";
  vi.advanceTimersToNextFrame();
  expect(document.activeElement).toBe(sheet.lastElementChild);
});

test("focus stays on a row chosen before the first visible frame", () => {
  const { sheet } = openHiddenSheet();
  sheet.style.visibility = "visible";
  const first = sheet.querySelector("button")!;
  first.focus();
  vi.advanceTimersToNextFrame();
  expect(document.activeElement).toBe(first);
});

test("closing a hidden sheet cancels pending focus", () => {
  const { sheet, close } = openHiddenSheet();
  close?.();
  sheet.style.visibility = "visible";
  vi.advanceTimersToNextFrame();
  expect(document.activeElement).toBe(document.body);
});
