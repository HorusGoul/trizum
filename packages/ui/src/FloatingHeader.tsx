import { LazyMotion, domAnimation, m, useTransform, type MotionValue } from "motion/react";
import type { ReactNode } from "react";

/** Place inside a floating-navigation container, above the scrolling content. */
export function FloatingHeader({
  leading,
  title,
  banner,
  children,
}: {
  leading?: ReactNode;
  title: string;
  banner?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="top-safe-offset-3 px-safe-or-3.5 pointer-events-none absolute inset-x-0 z-10 container">
      <div className="flex items-center gap-2 [contain:layout]">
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

/** Reserve exactly the space surrendered by the title, even mid-swipe. */
export function FloatingHeaderAction({
  active,
  progress,
  children,
}: {
  active: boolean;
  progress: MotionValue<number>;
  children: ReactNode;
}) {
  // Resize only this slot so both glass surfaces retain round ends, the
  // title can wrap and the trailing button stays fixed at the outside edge.
  const width = useTransform(progress, [0, 1], ["0rem", "3rem"]);
  const opacity = useTransform(progress, [0.2, 0.9], [0, 1]);
  const scale = useTransform(progress, [0, 0.8], [0.2, 1]);

  return (
    <LazyMotion features={domAnimation}>
      <m.div
        inert={!active}
        aria-hidden={!active}
        className="flex shrink-0 justify-center overflow-clip"
        style={{ width, opacity, scale }}
      >
        {children}
      </m.div>
    </LazyMotion>
  );
}
