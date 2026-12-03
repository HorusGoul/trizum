// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ButtonContext } from "react-aria-components";
import { afterEach, beforeEach, expect, test } from "vite-plus/test";
import { Button } from "@trizum/ui/Button";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  // SAFETY: React uses this optional test-only flag to check act boundaries.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

test("a button does not look pressed while what it opens is showing", async () => {
  // Menu, popover, and dialog triggers report their button as pressed through
  // this context for as long as the overlay is open.
  await act(async () =>
    root.render(
      <ButtonContext value={{ isPressed: true, "aria-expanded": true }}>
        <Button>Add payment method</Button>
      </ButtonContext>,
    ),
  );

  const trigger = container.querySelector("button");

  expect(trigger?.getAttribute("aria-expanded")).toBe("true");
  expect(trigger?.className).not.toContain("scale-90");
});
