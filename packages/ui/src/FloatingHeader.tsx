import type { MotionValue } from "motion/react";
import type { LinkProps } from "react-aria-components";
import { cn } from "./utils.js";
import { RowLink } from "./RowLink.js";
import { useMediaQuery } from "./useMediaQuery.js";
import { type ReactNode, type Ref, useId, useLayoutEffect, useRef } from "react";

/** Linked titles float above the scroller. Plain titles stay in the normal flow. */
export function FloatingHeader({
  ref,
  titleId,
  subtitle,
  className,
  progress,
  leading,
  title,
  titleLink,
  scrollOnMobile = false,
  banner,
  children,
}: {
  ref?: Ref<HTMLElement>;
  titleId?: string;
  subtitle?: ReactNode;
  className?: string;
  progress?: MotionValue<number>;
  leading?: ReactNode;
  title: string;
  titleLink?: { href: LinkProps["href"]; description: string };
  scrollOnMobile?: boolean;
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

  const titleStyle =
    "min-w-0 flex-1 text-left text-[1.0625rem] leading-5 font-semibold tracking-tight [contain:layout] max-[365px]:text-base";

  return (
    <header
      ref={ref}
      className={cn(
        "px-safe-or-3.5 container z-10",
        titleLink
          ? "not-dark:navigation-edge pt-safe-offset-3 pointer-events-none absolute inset-x-0 top-0 pb-3"
          : cn(
              "pt-safe-offset-3 top-0 shrink-0 pb-3 not-dark:[--navigation-overhang:0.5rem]",
              scrollOnMobile ? "md:navigation-edge md:sticky" : "navigation-edge sticky",
            ),
        className,
      )}
    >
      <div ref={row} className="navigation-row flex items-center gap-2 [contain:layout]">
        {leading && (
          <div className="navigation-glass pointer-events-auto flex h-12 shrink-0 items-center">
            {leading}
          </div>
        )}
        {titleLink ? (
          <h1 id={titleId} className={cn(titleStyle, "navigation-glass pointer-events-auto h-12")}>
            <RowLink
              href={titleLink.href}
              aria-describedby={descriptionId}
              className="flex h-full items-center rounded-full px-4 max-[365px]:px-3"
            >
              {label}
              <span hidden id={descriptionId}>
                {titleLink.description}
              </span>
            </RowLink>
          </h1>
        ) : (
          <div className={cn(titleStyle, "flex min-h-12 flex-col justify-center px-1")}>
            <h1 id={titleId} className="truncate">
              {title}
            </h1>
            {subtitle}
          </div>
        )}
        {children && (
          <div className="navigation-glass pointer-events-auto flex h-12 shrink-0 items-center empty:hidden">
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
