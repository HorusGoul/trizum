import { useLayoutEffect, type ReactNode, type RefObject } from "react";

/** Precision step (px) for the binary search; small enough to feel seamless. */
const FIT_STEP_PX = 0.5;
const FIT_MAX_ITERATIONS = 10;

/** Extra height slack (as a share of line-height) for tall diacritics and emoji. */
const LINE_HEIGHT_SLACK = 0.28;

export interface UseFitTextOptions {
  /** Re-run measurement whenever the displayed content changes. */
  contentKey: ReactNode;
  /**
   * Maximum allowed line count.
   * - `1`: single line (`scrollWidth <= clientWidth`).
   * - `> 1`: multi-line (no horizontal word overflow AND height within `maxLines` lines).
   */
  maxLines?: number;
  /** Minimum font size as a fraction of the CSS-computed starting size. */
  minScale?: number;
  /** Absolute floor in CSS px so text stays legible. */
  minPx?: number;
  /** Optional explicit starting size in px instead of reading CSS `font-size`. */
  basePx?: number;
  /** Also require `scrollHeight <= container.clientHeight` (e.g., fixed-size stickers). */
  fitHeight?: boolean;
  /** Optional off-flow ghost element whose `scrollWidth` is measured against `target.clientWidth`. */
  measureRef?: RefObject<HTMLElement | null>;
  /** Optional bounding box checked for height and observed for resize (defaults to `target.parentElement ?? target`). */
  boundsRef?: RefObject<HTMLElement | null>;
  /**
   * When `target` lives inside a shrink-to-fit wrapper (such as `InkStamp`), observe the
   * wrapper's parent instead so shrinking the font does not re-trigger `ResizeObserver`.
   */
  observeAncestorLevel?: 1 | 2;
}

/**
 * Scales an element's `fontSize` down synchronously before paint whenever its text overflows
 * horizontally or exceeds `maxLines`. When the text already fits at its CSS size, no inline
 * override is left behind so responsive container-query sizes stay untouched.
 */
export function useFitText(
  targetRef: RefObject<HTMLElement | null>,
  {
    contentKey,
    maxLines = 1,
    minScale = 0.45,
    minPx = 9,
    basePx,
    fitHeight = false,
    measureRef,
    boundsRef,
    observeAncestorLevel = 1,
  }: UseFitTextOptions,
) {
  useLayoutEffect(() => {
    const target = targetRef.current;

    if (!target) return;

    let cancelled = false;
    let lastWidth = -1;
    let lastHeight = -1;

    const getObservedElement = () => {
      if (boundsRef?.current) return boundsRef.current;

      const parent = target.parentElement;

      if (observeAncestorLevel === 2) return parent?.parentElement ?? parent ?? target;

      return parent ?? target;
    };

    const fitsAt = (size: number) => {
      const ghost = measureRef?.current;

      if (ghost) {
        const availableWidth = target.clientWidth;

        return availableWidth <= 0 || ghost.scrollWidth <= availableWidth + 0.5;
      }

      const clientWidth = target.clientWidth;

      if (clientWidth <= 0) return true;

      if (target.scrollWidth > clientWidth + 0.5) return false;

      if (maxLines > 1) {
        const computed = getComputedStyle(target);
        const lineHeight = Number.parseFloat(computed.lineHeight) || size * 0.95;

        const paddingY =
          (Number.parseFloat(computed.paddingTop) || 0) +
          (Number.parseFloat(computed.paddingBottom) || 0);

        const contentHeight = target.scrollHeight - paddingY;
        const maxAllowedHeight = lineHeight * (maxLines + LINE_HEIGHT_SLACK);

        if (contentHeight > maxAllowedHeight) return false;
      }

      if (fitHeight) {
        const bounds = boundsRef?.current ?? target;

        if (bounds.clientHeight > 0 && target.scrollHeight > bounds.clientHeight + 1) {
          return false;
        }
      }

      return true;
    };

    const fit = () => {
      if (cancelled) return;

      if (basePx !== undefined) {
        target.style.fontSize = `${basePx}px`;
      } else {
        target.style.fontSize = "";
      }

      const maxSize = basePx ?? Number.parseFloat(getComputedStyle(target).fontSize);

      if (!Number.isFinite(maxSize) || maxSize <= 0) return;

      if (fitsAt(maxSize)) return;

      const floor = Math.min(maxSize, Math.max(minPx, maxSize * minScale));
      let lo = floor;
      let hi = maxSize;

      for (
        let iteration = 0;
        iteration < FIT_MAX_ITERATIONS && hi - lo > FIT_STEP_PX;
        iteration++
      ) {
        const mid = (lo + hi) / 2;

        target.style.fontSize = `${mid}px`;

        if (fitsAt(mid)) {
          lo = mid;
        } else {
          hi = mid;
        }
      }

      const snapped = Math.floor(lo / FIT_STEP_PX) * FIT_STEP_PX;

      target.style.fontSize = `${Math.max(floor, snapped)}px`;
    };

    fit();

    const observed = getObservedElement();
    let observer: ResizeObserver | null = null;

    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((entries) => {
        const box = entries[0]?.contentRect;

        if (!box) return;

        const width = Math.round(box.width);
        const height = Math.round(box.height);

        if (width === lastWidth && height === lastHeight) return;

        lastWidth = width;
        lastHeight = height;
        fit();
      });
      observer.observe(observed);
    }

    if (typeof document !== "undefined" && "fonts" in document) {
      void document.fonts.ready.then(() => {
        if (!cancelled) fit();
      });
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [
    targetRef,
    contentKey,
    maxLines,
    minScale,
    minPx,
    basePx,
    fitHeight,
    measureRef,
    boundsRef,
    observeAncestorLevel,
  ]);
}
