import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from "motion/react";
import { Sheet } from "react-modal-sheet";
import { cn, type ClassName } from "./utils.js";

const compactFraction = 0.65;

// Match new space with padding so the scroll range stays constant. The first
// row moves with the header until the sheet is full, then scrolls beneath it.
function followSheetScroll(surface: HTMLElement, body: HTMLElement, scroller: HTMLElement) {
  let travel = 0;
  let growth = 0;

  function update() {
    const nextTravel = window.innerHeight * (1 - compactFraction);
    const next = Math.min(nextTravel, Math.max(0, scroller.scrollTop));

    if (next === growth && nextTravel === travel) return;
    travel = nextTravel;
    growth = next;
    surface.style.maxHeight = `calc(${compactFraction * 100}dvh + ${growth}px)`;

    // As the top edge reaches the safe area, transfer that part of the
    // padding above the header so the controls stay clear of the notch.
    body.style.paddingTop = `max(0px, calc(var(--safe-area-inset-top) - ${travel - growth}px))`;
    scroller.style.paddingTop = `min(${growth}px, calc(${travel}px - var(--safe-area-inset-top)))`;
  }

  scroller.style.overflowAnchor = "none";
  update();
  scroller.addEventListener("scroll", update);
  window.addEventListener("resize", update);

  return {
    growth: () => growth,
    disconnect: () => {
      scroller.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      scroller.style.overflowAnchor = "";
      scroller.style.paddingTop = "";
      body.style.paddingTop = "";
      surface.style.maxHeight = "";
    },
  };
}

export function SheetSurface({
  animateResize = false,
  children,
  contentClassName,
  expandFrom,
}: {
  animateResize?: boolean;
  children: ReactNode;
  contentClassName?: ClassName;
  expandFrom?: RefObject<HTMLDivElement | null>;
}) {
  const { y } = Sheet.useContext();
  const surface = useRef<HTMLDivElement>(null);
  const background = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const offset = useMotionValue(0);
  const reduceMotion = useReducedMotion();

  // Paint the extension in the same frame as the translation, including the
  // first frame of a shrink, before Motion's next scheduled render.
  function extendBackground() {
    if (background.current) {
      background.current.style.bottom = `${Math.min(0, y.get() + offset.get())}px`;
    }
  }

  useMotionValueEvent(y, "change", extendBackground);
  useMotionValueEvent(offset, "change", (value) => {
    if (surface.current) surface.current.style.transform = value ? `translateY(${value}px)` : "";
    extendBackground();
  });

  useLayoutEffect(() => {
    const element = surface.current;
    const body = content.current;
    const scroller = expandFrom?.current;

    if (!element || !body) return;

    const scroll = scroller && followSheetScroll(element, body, scroller);

    if (!animateResize || reduceMotion) return scroll?.disconnect;

    // Only spring changes in intrinsic height. Scroll already carries the
    // user's velocity, including momentum and reversals.
    let height = element.getBoundingClientRect().height - (scroll?.growth() ?? 0);

    const observer = new ResizeObserver(([entry]) => {
      const next = entry.contentRect.height - (scroll?.growth() ?? 0);

      if (Math.abs(next - height) < 0.5) return;
      const velocity = offset.getVelocity();
      offset.jump(offset.get() + next - height);
      height = next;
      animate(offset, 0, { type: "spring", stiffness: 440, damping: 42, velocity });
    });

    observer.observe(element);

    return () => {
      observer.disconnect();
      offset.jump(0);
      scroll?.disconnect();
    };
  }, [animateResize, expandFrom, offset, reduceMotion]);

  return (
    <div ref={surface} className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={background}
        aria-hidden="true"
        data-sheet-surface=""
        className="surface shadow-overlay pointer-events-none absolute inset-0 rounded-t-[2rem]"
      />
      <div
        ref={content}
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
