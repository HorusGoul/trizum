// @vitest-environment jsdom

import { act, Activity, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { CardLink } from "@trizum/ui/CardLink";
import { RowButton } from "@trizum/ui/RowButton";
import { RowLink } from "@trizum/ui/RowLink";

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

async function render(node: ReactNode) {
  await act(async () => root.render(node));
}

function click(element: Element, detail: number) {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, detail });
  element.dispatchEvent(event);

  return event;
}

async function hold(element: Element, duration = 600) {
  await act(async () => {
    element.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        pointerType: "touch",
        width: 20,
        height: 20,
      }),
    );
  });
  await act(async () => vi.advanceTimersByTime(duration));
  await act(async () => {
    window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
  });
}

test("a pending row that can be held neither acts nor submits its form", async () => {
  const onPress = vi.fn<() => void>();
  const onSubmit = vi.fn<(event: Event) => void>((event) => event.preventDefault());

  await render(
    <form>
      <RowButton type="submit" isPending onPress={onPress} onLongPress={() => {}}>
        Save
      </RowButton>
    </form>,
  );

  container.querySelector("form")!.addEventListener("submit", onSubmit);
  const button = container.querySelector("button")!;
  await act(async () => button.click());

  expect(onPress).not.toHaveBeenCalled();
  expect(onSubmit).not.toHaveBeenCalled();
  expect(button.getAttribute("aria-disabled")).toBe("true");
});

test("a disabled link that can be held cannot be reached or followed", async () => {
  await render(
    <RowLink href="/somewhere" isDisabled onLongPress={() => {}}>
      Somewhere
    </RowLink>,
  );

  expect(container.querySelector("a")).toBeNull();
  const link = container.querySelector('[role="link"]')!;
  expect(link.getAttribute("href")).toBeNull();
  expect(link.getAttribute("tabindex")).toBeNull();
  expect(link.getAttribute("aria-disabled")).toBe("true");
});

test.each(["plain", "long-press"])(
  "a %s card returns at full size after quick navigation",
  async (kind) => {
    vi.useFakeTimers();

    const onLongPress = kind === "long-press" ? () => {} : undefined;

    const screen = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <CardLink href="/details" onLongPress={onLongPress}>
          Details
        </CardLink>
      </Activity>
    );

    await render(screen("visible"));
    const link = container.querySelector("a")!;
    link.addEventListener("click", (event) => event.preventDefault());
    await act(async () => link.click());
    expect(link.className).toContain("scale-[0.97]");

    // The stack hides the previous screen before the minimum press time elapses.
    await render(screen("hidden"));
    await act(async () => vi.advanceTimersByTime(300));
    await render(screen("visible"));
    expect(link.className).not.toContain("scale-[0.97]");
  },
);

test("a hold cancels only the click that ends it", async () => {
  vi.useFakeTimers();
  const onLongPress = vi.fn<() => void>();

  await render(
    <RowLink href="/somewhere" onLongPress={onLongPress}>
      Somewhere
    </RowLink>,
  );

  const link = container.querySelector("a")!;
  link.addEventListener("click", (event) => event.preventDefault());
  await hold(link);
  expect(onLongPress).toHaveBeenCalledOnce();

  // The browser's click for the held press must not navigate.
  let cancelledByHold = false;
  link.addEventListener("click", (event) => (cancelledByHold = event.defaultPrevented), {
    capture: true,
    once: true,
  });
  await act(async () => void click(link, 1));
  expect(cancelledByHold).toBe(true);

  // A later click that starts without a pointer press, as assistive technology sends, goes through.
  await hold(link);
  await act(async () => vi.advanceTimersByTime(400));
  let cancelledLater = true;
  link.addEventListener("click", (event) => (cancelledLater = event.defaultPrevented), {
    capture: true,
    once: true,
  });
  await act(async () => void click(link, 1));
  expect(cancelledLater).toBe(false);
});

test("a second long hold on a link still does not navigate", async () => {
  vi.useFakeTimers();

  await render(
    <RowLink href="/somewhere" onLongPress={() => {}}>
      Somewhere
    </RowLink>,
  );

  const link = container.querySelector("a")!;
  link.addEventListener("click", (event) => event.preventDefault());

  // Each hold lasts well past the threshold, with its click arriving a little after release.
  for (const _attempt of [1, 2]) {
    await hold(link, 920);
    await act(async () => vi.advanceTimersByTime(155));

    let cancelledByHold = false;
    link.addEventListener("click", (event) => (cancelledByHold = event.defaultPrevented), {
      capture: true,
      once: true,
    });
    await act(async () => void click(link, 1));
    expect(cancelledByHold).toBe(true);

    await act(async () => vi.advanceTimersByTime(1000));
  }
});

test("a row that can be held keeps the caller's attributes and capture handlers", async () => {
  const onClickCapture = vi.fn<() => void>();

  await render(
    <RowButton lang="es" onClickCapture={onClickCapture} onLongPress={() => {}}>
      Guardar
    </RowButton>,
  );

  const button = container.querySelector("button")!;
  await act(async () => button.click());

  expect(button.getAttribute("lang")).toBe("es");
  expect(onClickCapture).toHaveBeenCalledOnce();
});

test("a hold does nothing once its row is gone", async () => {
  vi.useFakeTimers();
  const onLongPress = vi.fn<() => void>();

  await render(<RowButton onLongPress={onLongPress}>Edit</RowButton>);

  const button = container.querySelector("button")!;
  await act(async () => {
    button.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        pointerType: "touch",
        width: 20,
        height: 20,
      }),
    );
  });
  await act(async () => vi.advanceTimersByTime(120));
  await render(null);
  await act(async () => vi.advanceTimersByTime(600));

  expect(onLongPress).not.toHaveBeenCalled();
});
