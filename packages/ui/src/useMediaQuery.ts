import { useSyncExternalStore } from "react";

export function useMediaQuery(query: string, fallbackValue = false) {
  return useSyncExternalStore(
    (onStoreChange) => {
      if (typeof window === "undefined" || !window.matchMedia) {
        return () => {};
      }

      const mediaQuery = window.matchMedia(query);
      mediaQuery.addEventListener("change", onStoreChange);

      return () => {
        mediaQuery.removeEventListener("change", onStoreChange);
      };
    },
    () => {
      if (typeof window === "undefined" || !window.matchMedia) {
        return fallbackValue;
      }

      return window.matchMedia(query).matches;
    },
    () => fallbackValue,
  );
}
