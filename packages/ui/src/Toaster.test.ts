import { describe, expect, test } from "vite-plus/test";
import { toastMobileOffset, toastOffset, toastStyle } from "./Toaster.config.js";

describe("Toaster", () => {
  test("keeps toasts outside viewport safe areas", () => {
    expect(toastOffset).toEqual({
      top: "calc(var(--safe-area-inset-top) + 1.5rem)",
      right: "calc(var(--safe-area-inset-right) + 1.5rem)",
      bottom: "calc(var(--safe-area-inset-bottom) + 1.5rem)",
      left: "calc(var(--safe-area-inset-left) + 1.5rem)",
    });

    expect(toastMobileOffset).toEqual({
      top: "calc(var(--safe-area-inset-top) + 1rem)",
      right:
        "max(calc(var(--safe-area-inset-left) + 1rem), calc(var(--safe-area-inset-right) + 1rem))",
      bottom: "calc(var(--safe-area-inset-bottom) + 1rem)",
      left: "max(calc(var(--safe-area-inset-left) + 1rem), calc(var(--safe-area-inset-right) + 1rem))",
    });
    expect(toastStyle["--width"]).toBe("min(24rem, calc(100vw - 2rem))");
  });
});
