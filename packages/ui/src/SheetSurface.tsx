import { useLayoutEffect, useRef, type ReactNode } from "react";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { Sheet } from "react-modal-sheet";
import { cn, type ClassName } from "./utils.js";

/** Stretches the sheet's decoration during overdrag without changing content or snap measurements. */
export function SheetSurface({
  animateResize = false,
  children,
  contentClassName,
}: {
  animateResize?: boolean;
  children: ReactNode;
  contentClassName?: ClassName;
}) {
  const { y } = Sheet.useContext();
  const surface = useRef<HTMLDivElement>(null);
  const offset = useMotionValue(0);
  const reduceMotion = useReducedMotion();
  const bottom = useTransform(() => Math.min(0, y.get() + offset.get()));

  useLayoutEffect(() => {
    const element = surface.current;

    if (!element || !animateResize || reduceMotion) return;

    // Layout takes the new size immediately. Keep the top edge at its previous screen
    // position before paint, then spring the difference away independently of drag.
    let height = element.getBoundingClientRect().height;

    const unsubscribe = offset.on("change", (value) => {
      element.style.transform = value ? `translateY(${value}px)` : "";
    });

    const observer = new ResizeObserver(([entry]) => {
      const next = entry.contentRect.height;

      if (next === height) return;
      const velocity = offset.getVelocity();
      offset.jump(offset.get() + next - height);
      height = next;
      animate(offset, 0, { type: "spring", stiffness: 440, damping: 42, velocity });
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
      offset.jump(0);
      unsubscribe();
    };
  }, [animateResize, offset, reduceMotion]);

  return (
    <div ref={surface} className="relative flex min-h-0 flex-1 flex-col">
      <motion.div
        aria-hidden="true"
        data-sheet-surface=""
        className="surface shadow-overlay pointer-events-none absolute inset-x-0 top-0 rounded-t-[2rem]"
        style={{ bottom }}
      />
      <div
        className={cn(
          "relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[2rem] [--field-fill:var(--color-neutral-100)] text-neutral-950 dark:text-neutral-50",
          contentClassName,
        )}
      >
        {children}
      </div>
    </div>
  );
}
