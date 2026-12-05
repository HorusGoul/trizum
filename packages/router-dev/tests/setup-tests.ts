import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

if (typeof Error.isError !== "function") {
  Object.defineProperty(Error, "isError", {
    value(value: unknown) {
      return value instanceof Error;
    },
  });
}

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

if (typeof window !== "undefined") {
  window.scrollTo = vi.fn<(...args: any[]) => void>();
}
