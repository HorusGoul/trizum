// @vitest-environment jsdom
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vite-plus/test";
import { createBackGesture } from "./backGesture.js";
import { EdgeSwipe } from "./EdgeSwipe.js";

function mountSwipe() {
  const end = vi.fn<(commit: boolean, velocity?: number) => void>();
  const update = vi.fn<(progress: number) => void>();

  const backGesture = createBackGesture({
    presenter: {
      begin: () => true,
      update,
      end,
      subscribe: () => () => true,
      getState: () => {
        throw new Error("The presenter accepted the gesture");
      },
      finishNow: () => {},
    },
    beginSheetGesture: () => undefined,
    overlayTarget: () => undefined,
    back: () => {},
  });

  const container = document.createElement("div");
  const root = createRoot(container);
  flushSync(() => root.render(<EdgeSwipe backGesture={backGesture} />));
  const edge = container.firstElementChild!;
  edge.setPointerCapture = () => {};

  function pointer(type: string, x: number, at: number, pointerId = 1) {
    const event = new PointerEvent(type, { bubbles: true, clientX: x, pointerId });
    Object.defineProperty(event, "timeStamp", { value: at });
    edge.dispatchEvent(event);
  }

  return { backGesture, pointer, end, update, unmount: () => root.unmount() };
}

test("includes the last position and release speed even before the first frame", () => {
  const { pointer, end, update, unmount } = mountSwipe();
  pointer("pointerdown", 2, 1);
  pointer("pointermove", 20, 11);
  pointer("pointerup", 50, 21);

  expect(update).toHaveBeenLastCalledWith(40 / window.innerWidth);
  expect(end).toHaveBeenCalledWith(true, 2000 / window.innerWidth);
  unmount();
});

test("a pause or a quick reversal cancels an earlier flick", () => {
  const { pointer, end, unmount } = mountSwipe();
  pointer("pointerdown", 2, 1);
  pointer("pointermove", 90, 20);
  pointer("pointerup", 90, 200);
  expect(end).toHaveBeenCalledWith(false, 0);

  pointer("pointerdown", 2, 350);
  pointer("pointermove", 800, 360);
  pointer("pointermove", 760, 370);
  pointer("pointermove", 720, 380);
  pointer("pointermove", 680, 390);
  pointer("pointerup", 640, 400);
  expect(end).toHaveBeenLastCalledWith(false, -4000 / window.innerWidth);
  unmount();
});

test.each(["lostpointercapture", "pointercancel"])("%s ends only the captured swipe", (type) => {
  const { pointer, end, unmount } = mountSwipe();
  pointer("pointerdown", 2, 1);
  pointer("pointermove", 700, 50);
  pointer(type, 700, 51, 2);
  expect(end).not.toHaveBeenCalled();
  pointer(type, 700, 52);
  pointer("pointerup", 700, 53);
  expect(end).toHaveBeenCalledExactlyOnceWith(false, 0);
  unmount();
});

test("a burst of Android progress events retains the speed across frames", () => {
  const { backGesture, end, unmount } = mountSwipe();
  backGesture.begin("right");
  backGesture.update(0.125, 10);

  for (let i = 1; i <= 8; i++) backGesture.update(0.125 + i / 64, 30);

  const velocity = backGesture.releaseVelocity(30);
  backGesture.end(true, velocity);
  expect(end).toHaveBeenCalledWith(true, 6.25);
  unmount();
});
