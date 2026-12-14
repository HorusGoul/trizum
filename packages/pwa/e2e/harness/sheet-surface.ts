import type { Locator } from "@playwright/test";

// The fill extends past the screen. Measure the portion visible through the sheet's clips.
export function visibleSheetBounds(surface: Locator) {
  return surface.evaluate(
    (element) =>
      new Promise<{ x: number; y: number; width: number; bottom: number }>((resolve) => {
        const observer = new IntersectionObserver(([entry]) => {
          observer.disconnect();
          const { x, y, width, bottom } = entry.intersectionRect;
          resolve({ x, y, width, bottom });
        });

        observer.observe(element);
      }),
  );
}
