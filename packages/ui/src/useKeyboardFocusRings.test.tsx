// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setInteractionModality } from "react-aria";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { RowButton } from "@trizum/ui/RowButton";
import { UIProvider } from "@trizum/ui/UIProvider";

let root: Root;
let container: HTMLDivElement;

beforeEach(async () => {
  // SAFETY: React uses this optional test-only flag to check act boundaries.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  await act(async () =>
    root.render(
      <UIProvider locale="en" spriteHref="/sprite.svg">
        <RowButton>Revolut</RowButton>
      </UIProvider>,
    ),
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

/**
 * Focus the row the way a browser does when it moves focus by itself: React Aria
 * has classified it as not coming from a pointer before the app sees the event.
 */
async function focusWithoutInput(row: HTMLElement) {
  await act(async () => {
    setInteractionModality("virtual");
    row.focus();
  });
}

test("focus that follows touch shows no ring", async () => {
  const row = container.querySelector("button")!;

  await act(async () => {
    row.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  await focusWithoutInput(row);

  expect(document.activeElement).toBe(row);
  expect(row.hasAttribute("data-focus-visible")).toBe(false);
});

test("focus that follows the keyboard keeps its ring", async () => {
  const row = container.querySelector("button")!;

  await act(async () => {
    row.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  });
  await focusWithoutInput(row);

  expect(row.hasAttribute("data-focus-visible")).toBe(true);
});
