import { useLayoutEffect, useRef, type ReactNode } from "react";
import { animate, useMotionValue, useMotionValueEvent, useReducedMotion } from "motion/react";
import { Sheet } from "react-modal-sheet";
import { cn, type ClassName } from "./utils.js";

export function SheetSurface({
  animateResize = false,
  children,
  contentClassName,
  expandOnScroll = false,
}: {
  animateResize?: boolean;
  children: ReactNode;
  contentClassName?: ClassName;
  expandOnScroll?: boolean;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const offset = useMotionValue(0);
  const reduceMotion = useReducedMotion();

  useMotionValueEvent(offset, "change", (value) => {
    if (surface.current) surface.current.style.transform = value ? `translateY(${value}px)` : "";
  });

  useLayoutEffect(() => {
    const element = surface.current;
    const scroller = scrollRef.current;

    if (!element || !animateResize || reduceMotion) return;

    // The browser can clamp scrollTop when an edit collapses. Keep the last
    // visible edge so the spring includes the part lost to that clamp.
    const edge = () =>
      scroller
        ? Math.max(0, element.offsetTop - scroller.scrollTop)
        : -element.getBoundingClientRect().height;

    let top = edge();
    let height = element.offsetHeight;
    let viewportHeight = window.innerHeight;

    const rememberScroll = () => {
      // Only record the position. Native scrolling owns every visual update.
      if (element.offsetHeight === height) top = edge();
    };

    const observer = new ResizeObserver(() => {
      height = element.offsetHeight;
      const next = edge();

      // Rotation changes the resting edge and can shrink the fill in one frame.
      if (viewportHeight !== window.innerHeight) {
        viewportHeight = window.innerHeight;
        top = next;
        offset.jump(0);

        return;
      }

      if (Math.abs(next - top) < 0.5) return;
      const velocity = offset.getVelocity();
      offset.jump(offset.get() + top - next);
      top = next;
      animate(offset, 0, { type: "spring", stiffness: 440, damping: 42, velocity });
    });

    observer.observe(element);

    if (scroller) observer.observe(scroller);

    // A press can collapse the panel before the pending scroll event fires.
    scroller?.addEventListener("scroll", rememberScroll);
    scroller?.addEventListener("click", rememberScroll, true);
    scroller?.addEventListener("keydown", rememberScroll, true);

    return () => {
      observer.disconnect();
      scroller?.removeEventListener("scroll", rememberScroll);
      scroller?.removeEventListener("click", rememberScroll, true);
      scroller?.removeEventListener("keydown", rememberScroll, true);
      offset.jump(0);
    };
  }, [animateResize, expandOnScroll, offset, reduceMotion]);

  const panel = (
    <div
      ref={surface}
      className={cn(
        "relative flex min-h-0 flex-col",
        expandOnScroll ? "pointer-events-auto flex-none" : "flex-1",
      )}
    >
      {/* The sheet clips the extra fill at the viewport edge. Move it with the
          panel through overdrag and resize without laying it out each frame. */}
      <div
        aria-hidden="true"
        data-sheet-surface=""
        className="surface shadow-overlay pointer-events-none absolute inset-x-0 top-0 -bottom-[100vh] rounded-t-[2rem]"
      />
      <div
        className={cn(
          "relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-t-[2rem] [--field-fill:var(--color-neutral-100)] text-neutral-950 dark:text-neutral-50",
          expandOnScroll && "overflow-clip",
          contentClassName,
        )}
      >
        {children}
      </div>
    </div>
  );

  if (!expandOnScroll) return panel;

  // One native scroll moves the entire panel through the empty space above
  // it. The sticky header takes over at the top, even during a fast fling.
  return (
    <>
      <Sheet.Content
        scrollRef={scrollRef}
        scrollStyle={{ overflowY: "auto" }}
        scrollClassName="no-scrollbar [overflow-anchor:none]"
      >
        <div className="relative flex min-h-full flex-col justify-end overflow-clip pt-[35dvh]">
          {panel}
        </div>
      </Sheet.Content>
      {/* Overdrag moves the scrollport itself, so its children cannot fill the exposed strip. */}
      <div
        aria-hidden="true"
        className="surface pointer-events-none absolute inset-x-0 top-full h-full"
      />
    </>
  );
}
