// @vitest-environment jsdom

import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";
import { scrollFieldAboveFooter } from "./scrollFieldAboveFooter.ts";

class MockVisualViewport extends EventTarget {
  offsetTop = 0;
  height = 800;
}

let viewport: MockVisualViewport;
let field: HTMLInputElement;
let footer: HTMLDivElement;

beforeEach(() => {
  viewport = new MockVisualViewport();
  vi.stubGlobal("visualViewport", viewport);
  vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    cb(0);

    return 1;
  });

  field = document.createElement("input");
  footer = document.createElement("div");
  document.body.append(field, footer);

  vi.spyOn(field, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 500, 300, 40));
  vi.spyOn(footer, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 740, 390, 60));
});

afterEach(() => {
  field.remove();
  footer.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("keeps scrolling on visualViewport resizes until the field blurs", () => {
  field.focus();
  scrollFieldAboveFooter(field, footer);
  expect(window.scrollBy).not.toHaveBeenCalled();

  // Keyboard opens later while the input is still focused.
  viewport.height = 480;
  viewport.dispatchEvent(new Event("resize"));
  expect(window.scrollBy).toHaveBeenCalledTimes(1);
  expect(window.scrollBy).toHaveBeenLastCalledWith({ top: 84, behavior: "smooth" });

  // Keyboard grows taller (e.g. emoji or suggestion strip) while still focused.
  viewport.height = 440;
  viewport.dispatchEvent(new Event("resize"));
  expect(window.scrollBy).toHaveBeenCalledTimes(2);
  expect(window.scrollBy).toHaveBeenLastCalledWith({ top: 124, behavior: "smooth" });

  // Once the field blurs, viewport resizes are ignored.
  field.blur();
  viewport.height = 400;
  viewport.dispatchEvent(new Event("resize"));
  expect(window.scrollBy).toHaveBeenCalledTimes(2);
});

test("stops listening when the returned cleanup runs before blur", () => {
  field.focus();

  const stop = scrollFieldAboveFooter(field, footer);

  stop();
  viewport.height = 420;
  viewport.dispatchEvent(new Event("resize"));
  expect(window.scrollBy).not.toHaveBeenCalled();
});
