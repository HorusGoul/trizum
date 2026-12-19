// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Popover } from "react-aria-components";
import { Menu, MenuItem, MenuTrigger } from "@trizum/ui/Menu";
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
  configureSounds({ profile: "subtle", volume: 30, muted: true });
});

test("a menu trigger plays its press, then keeps only the tint while the menu is open", async () => {
  vi.useFakeTimers();
  const audio = stubAudio();
  configureSounds({ profile: "expressive", volume: 30, muted: false });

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

  expect(audio).toHaveBeenCalledOnce();

  // Even an instant tap shows the press scale.
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(trigger.className).toContain("scale-[0.97]");

  await act(async () => vi.advanceTimersByTime(300));

  // The scale releases with the press; the tint stays to mark the trigger as active.
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(trigger.className).not.toContain("scale-[0.97]");
  expect(trigger.className).toContain("bg-neutral-950/10");
});

function stubAudio() {
  const audio = vi.fn<new () => object>(
    class {
      constructor() {
        throw new Error("Audio unavailable");
      }
    },
  );

  vi.stubGlobal("AudioContext", audio);

  return audio;
}

test("Subtle only plays opted-in presses and mute leaves actions working", async () => {
  const audio = stubAudio();
  const onPress = vi.fn<() => void>();
  const pressAction = vi.fn<() => void>();
  configureSounds({ profile: "subtle", volume: 30, muted: false });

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

  configureSounds({ profile: "subtle", volume: 30, muted: true });
  await act(async () => key.click());
  expect(pressAction).toHaveBeenCalledTimes(2);
  expect(audio).toHaveBeenCalledTimes(2);
});

test("Expressive adds one cue per ordinary activation and keeps submit and opted-out buttons silent", async () => {
  const audio = stubAudio();
  const onPress = vi.fn<() => void>();
  configureSounds({ profile: "expressive", volume: 30, muted: false });

  await act(async () =>
    root.render(
      <>
        <Button onPress={onPress}>Open</Button>
        <Button onPress={onPress} sound="tap">
          Tap
        </Button>
        <Button onPress={onPress} sound={false}>
          Copy
        </Button>
        <Button onPress={onPress} type="submit">
          Save
        </Button>
        <Button onPress={onPress} isDisabled>
          Disabled
        </Button>
      </>,
    ),
  );

  const [open, tap, copy, submit, disabled] = container.querySelectorAll("button");
  await act(async () => open.click());
  expect(audio).toHaveBeenCalledOnce();
  await act(async () => tap.click());
  await act(async () => copy.click());
  await act(async () => submit.click());
  await act(async () => disabled.click());
  expect(audio).toHaveBeenCalledTimes(2);
  expect(onPress).toHaveBeenCalledTimes(4);

  configureSounds({ profile: "expressive", volume: 30, muted: true });
  await act(async () => open.click());
  expect(audio).toHaveBeenCalledTimes(2);
  expect(onPress).toHaveBeenCalledTimes(5);
});
