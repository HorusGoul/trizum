import { useEffect, type RefObject } from "react";

const scrollCache = new Map<string, number>();

interface UseScrollRestorationOptions {
  cacheKey: string;
  scrollElementRef: RefObject<HTMLElement | null>;
}

export function useScrollRestoration({ cacheKey, scrollElementRef }: UseScrollRestorationOptions) {
  useEffect(() => {
    const element = scrollElementRef.current;

    if (!element) return;

    // A retained screen can lose its parent panel ref before layout cleanup.
    // Remember each scroll while the panel is live, including repeat visits.
    const save = () => scrollCache.set(cacheKey, element.scrollTop);
    element.addEventListener("scroll", save, { passive: true });

    const top = scrollCache.get(cacheKey);

    const frame =
      top === undefined
        ? undefined
        : requestAnimationFrame(() => {
            element.scrollTop = top;
          });

    return () => {
      element.removeEventListener("scroll", save);

      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [cacheKey, scrollElementRef]);
}
