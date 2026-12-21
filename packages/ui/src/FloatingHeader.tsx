import type { MotionValue } from "motion/react";
import { useMediaQuery } from "./useMediaQuery.js";
import { type ReactNode, useLayoutEffect, useRef } from "react";

/** Place inside a floating-navigation container, above the scrolling content. */
export function FloatingHeader({
  progress,
  leading,
  title,
  banner,
  children,
}: {
  progress?: MotionValue<number>;
  leading?: ReactNode;
  title: string;
  banner?: ReactNode;
  children?: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  useLayoutEffect(() => {
    if (!progress || reducedMotion || !row.current?.getAnimations) return;

    if (
      CSS.supports("timeline-scope: --navigation-tabs") &&
      CSS.supports("animation-timeline: --navigation-tabs")
    )
      return;

    // Only the fallback subscribes. Seek the same paused keyframes directly
    // so a scroll sample never invalidates styles across the header subtree.
    const animations = row.current
      .getAnimations({ subtree: true })
      .filter(
        (animation) =>
          animation instanceof CSSAnimation && animation.animationName.startsWith("navigation-"),
      );

    function update(value: number) {
      for (const animation of animations) animation.currentTime = value * 1000;
    }

    update(progress.get());

    return progress.on("change", update);
  }, [progress, reducedMotion]);

  return (
    <header className="top-safe-offset-3 px-safe-or-3.5 pointer-events-none absolute inset-x-0 z-10 container">
      <div ref={row} className="navigation-row flex items-center gap-2 [contain:layout]">
        {leading && (
          <div className="navigation-glass pointer-events-auto flex h-12 shrink-0 items-center">
            {leading}
          </div>
        )}
        <h1 className="navigation-glass pointer-events-auto flex h-12 min-w-0 flex-1 items-center justify-center px-3 text-center text-[1.0625rem] leading-5 font-semibold tracking-tight max-[365px]:px-2 max-[365px]:text-base">
          <span className="line-clamp-2 text-balance wrap-anywhere">{title}</span>
        </h1>
        {children && (
          <div className="navigation-glass pointer-events-auto flex h-12 shrink-0 items-center">
            {children}
          </div>
        )}
      </div>
      {banner}
    </header>
  );
}

export function FloatingHeaderAction({
  active,
  children,
}: {
  active: boolean;
  children: ReactNode;
}) {
  return (
    <div inert={!active} aria-hidden={!active} className="navigation-action flex size-12 shrink-0">
      {children}
    </div>
  );
}
