// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Menu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { Button } from "@trizum/ui/Button";
import { IconButton } from "@trizum/ui/IconButton";
import { UIProvider } from "@trizum/ui/UIProvider";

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
  vi.useRealTimers();
});

test("a menu trigger plays its press, then keeps only the tint while the menu is open", async () => {
  vi.useFakeTimers();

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

  // Even an instant tap shows the press scale.
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(trigger.className).toContain("scale-[0.97]");

  await act(async () => vi.advanceTimersByTime(300));

  // The scale releases with the press; the tint stays to mark the trigger as active.
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(trigger.className).not.toContain("scale-[0.97]");
  expect(trigger.className).toContain("bg-neutral-950/10");
});

test("an icon button grows when pressed, since a finger would cover a shrink", async () => {
  vi.useFakeTimers();

  await act(async () =>
    root.render(
      <UIProvider locale="en" spriteHref="/sprite.svg">
        <IconButton icon="lucide.plus" aria-label="Add" />
      </UIProvider>,
    ),
  );

  const button = container.querySelector("button")!;

  await act(async () => button.click());

  expect(button.className).toContain("scale-110");

  await act(async () => vi.advanceTimersByTime(300));

  expect(button.className).not.toContain("scale-110");
});
