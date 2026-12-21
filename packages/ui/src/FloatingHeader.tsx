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
      <div className="flex items-center gap-2">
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
