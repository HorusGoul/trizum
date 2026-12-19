// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Menu, MenuItem, MenuTrigger, Popover } from "react-aria-components";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { Button } from "@trizum/ui/Button";
import { IconButton } from "@trizum/ui/IconButton";
import { TileButton } from "@trizum/ui/TileButton";
import { UIProvider } from "@trizum/ui/UIProvider";
import { configureSounds } from "@trizum/ui/sounds";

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
  vi.unstubAllGlobals();
  configureSounds({ volume: 30, muted: true });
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

test("only enabled, opted-in presses play a cue and mute leaves actions working", async () => {
  const audio = vi.fn<new () => object>(
    class {
      constructor() {
        throw new Error("Audio unavailable");
      }
    },
  );

  vi.stubGlobal("AudioContext", audio);
  const onPress = vi.fn<() => void>();
  const pressAction = vi.fn<() => void>();
  configureSounds({ volume: 30, muted: false });

  await act(async () =>
    root.render(
      <UIProvider locale="en" spriteHref="/icons.svg">
        <Button onPress={onPress}>Back</Button>
        <Button sound="tap" isDisabled onPress={onPress}>
          Unavailable
        </Button>
        <IconButton sound="select" aria-label="Select" icon="lucide.plus" onPress={onPress} />
        <TileButton sound="type" pressAction={pressAction}>
          5
        </TileButton>
      </UIProvider>,
    ),
  );

  const [back, disabled, select, key] = container.querySelectorAll("button");
  await act(async () => back.click());
  await act(async () => disabled.click());
  expect(onPress).toHaveBeenCalledOnce();
  expect(audio).not.toHaveBeenCalled();

  await act(async () => select.click());
  expect(onPress).toHaveBeenCalledTimes(2);
  expect(audio).toHaveBeenCalledOnce();
  await act(async () => key.click());
  expect(pressAction).toHaveBeenCalledOnce();
  expect(audio).toHaveBeenCalledTimes(2);

  configureSounds({ volume: 30, muted: true });
  await act(async () => key.click());
  expect(pressAction).toHaveBeenCalledTimes(2);
  expect(audio).toHaveBeenCalledTimes(2);
});
