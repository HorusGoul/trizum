import type { MotionValue } from "motion/react";
import type { LinkProps } from "react-aria-components";
import { RowLink } from "./RowLink.js";
import { useMediaQuery } from "./useMediaQuery.js";
import { type ReactNode, useId, useLayoutEffect, useRef } from "react";

/** Place inside a floating-navigation container, above the scrolling content. */
export function FloatingHeader({
  progress,
  leading,
  title,
  titleLink,
  banner,
  children,
}: {
  progress?: MotionValue<number>;
  leading?: ReactNode;
  title: string;
  titleLink?: { href: LinkProps["href"]; description: string };
  banner?: ReactNode;
  children?: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const descriptionId = useId();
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

  const label = <span className="truncate">{title}</span>;
  const titleClass = "flex h-full items-center rounded-full px-4 max-[365px]:px-3";

  return (
    <header className="top-safe-offset-3 px-safe-or-3.5 pointer-events-none absolute inset-x-0 z-10 container">
      <div ref={row} className="navigation-row flex items-center gap-2 [contain:layout]">
        {leading && (
          <div className="navigation-glass pointer-events-auto flex h-12 shrink-0 items-center">
            {leading}
          </div>
        )}
        <h1 className="navigation-glass pointer-events-auto h-12 min-w-0 flex-1 text-left text-[1.0625rem] leading-5 font-semibold tracking-tight [contain:layout] max-[365px]:text-base">
          {titleLink ? (
            <RowLink href={titleLink.href} aria-describedby={descriptionId} className={titleClass}>
              {label}
              <span hidden id={descriptionId}>
                {titleLink.description}
              </span>
            </RowLink>
          ) : (
            <span className={titleClass}>{label}</span>
          )}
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
