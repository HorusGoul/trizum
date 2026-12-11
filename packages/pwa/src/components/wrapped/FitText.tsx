import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { cn } from "@trizum/ui/utils";
import { useFitText } from "./useFitText.ts";

const FIT_STEP_PX = 0.5;
const FIT_MAX_ITERATIONS = 10;

/** Minimum space kept for the dotted leader + flex gaps in a receipt row. */
const MIN_RECEIPT_LEADER_PX = 24;

export interface FitTextProps {
  as?: "p" | "span" | "div" | "h2";
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** Maximum lines allowed (1 for single-line auto-shrink, >1 for multi-line). */
  maxLines?: number;
  /** Minimum font size as a fraction of the CSS size (default 0.45). */
  minScale?: number;
  /** Hard minimum font size in px (default 9). */
  minPx?: number;
  /**
   * Final string to measure against when children animate (e.g., `CountUp`).
   * Renders an off-flow invisible probe so the font size stays steady while counting.
   */
  measureText?: string;
  /** Optional explicit key when children are JSX rather than a plain string. */
  contentKey?: ReactNode;
}

/**
 * Drop-in responsive text box that shrinks smoothly before truncating so any language,
 * currency, or participant name fits without clipping.
 */
export function FitText({
  as = "p",
  children,
  className,
  style,
  maxLines = 1,
  minScale = 0.45,
  minPx = 9,
  measureText,
  contentKey,
}: FitTextProps) {
  const ref = useRef<HTMLElement | null>(null);
  const ghostRef = useRef<HTMLSpanElement>(null);

  useFitText(ref, {
    contentKey: contentKey ?? measureText ?? children,
    maxLines,
    minScale,
    minPx,
    measureRef: measureText !== undefined ? ghostRef : undefined,
  });

  const mergedClassName = cn(
    maxLines === 1 ? "overflow-hidden text-ellipsis whitespace-nowrap" : "overflow-hidden",
    measureText !== undefined && "relative",
    className,
  );

  const setRef = (node: HTMLElement | null) => {
    ref.current = node;
  };

  const content = (
    <>
      {children}
      {measureText !== undefined ? (
        <span
          ref={ghostRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute top-0 left-0 whitespace-nowrap"
        >
          {measureText}
        </span>
      ) : null}
    </>
  );

  switch (as) {
    case "span":
      return (
        <span ref={setRef} className={mergedClassName} style={style}>
          {content}
        </span>
      );
    case "div":
      return (
        <div ref={setRef} className={mergedClassName} style={style}>
          {content}
        </div>
      );
    case "h2":
      return (
        <h2 ref={setRef} className={mergedClassName} style={style}>
          {content}
        </h2>
      );
    default:
      return (
        <p ref={setRef} className={mergedClassName} style={style}>
          {content}
        </p>
      );
  }
}

/**
 * Wraps a stack of thermal receipt `DottedRow` items and scales their font size uniformly
 * whenever any row's label + value would crowd out the dotted leader.
 */
export function ReceiptRows({
  children,
  className,
  contentKey,
  minPx = 8.5,
}: {
  children: ReactNode;
  className?: string;
  contentKey: string;
  minPx?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;

    if (!container) return;

    let cancelled = false;
    let lastWidth = -1;

    const allRowsFit = () => {
      const rows = container.querySelectorAll<HTMLElement>("[data-wrapped-row]");

      for (const row of rows) {
        const label = row.querySelector<HTMLElement>("[data-wrapped-label]");
        const value = row.querySelector<HTMLElement>("[data-wrapped-value]");

        if (!label || !value || row.clientWidth <= 0) continue;

        if (label.scrollWidth + value.scrollWidth + MIN_RECEIPT_LEADER_PX > row.clientWidth) {
          return false;
        }
      }

      return true;
    };

    const fit = () => {
      if (cancelled) return;

      container.style.fontSize = "";

      const maxSize = Number.parseFloat(getComputedStyle(container).fontSize);

      if (!Number.isFinite(maxSize) || maxSize <= 0) return;

      if (allRowsFit()) return;

      const floor = Math.min(maxSize, minPx);
      let lo = floor;
      let hi = maxSize;

      for (
        let iteration = 0;
        iteration < FIT_MAX_ITERATIONS && hi - lo > FIT_STEP_PX;
        iteration++
      ) {
        const mid = (lo + hi) / 2;

        container.style.fontSize = `${mid}px`;

        if (allRowsFit()) {
          lo = mid;
        } else {
          hi = mid;
        }
      }

      const snapped = Math.floor(lo / FIT_STEP_PX) * FIT_STEP_PX;

      container.style.fontSize = `${Math.max(floor, snapped)}px`;
    };

    fit();

    let observer: ResizeObserver | null = null;

    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver((entries) => {
        const width = Math.round(entries[0]?.contentRect.width ?? -1);

        if (width === lastWidth) return;

        lastWidth = width;
        fit();
      });
      observer.observe(container);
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
  }, [contentKey, minPx]);

  return (
    <div ref={containerRef} className={className}>
      {children}
    </div>
  );
}
