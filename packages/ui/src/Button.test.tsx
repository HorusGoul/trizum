// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Menu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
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

test("a button does not look pressed while the menu it opens is showing", async () => {
  await act(async () =>
    root.render(
      <MenuTrigger>
        <Button>Add payment method</Button>
        <Popover>
          <Menu aria-label="Payment methods">
            <MenuItem>Bizum</MenuItem>
          </Menu>
        </Popover>
      </MenuTrigger>,
    ),
  );

  const trigger = container.querySelector("button")!;

  await act(async () => trigger.click());

  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  // React Aria still reports the trigger as pressed while the menu is open.
  expect(trigger.hasAttribute("data-pressed")).toBe(true);
  expect(trigger.className).not.toContain("scale-90");
});
