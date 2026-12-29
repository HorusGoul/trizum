import type { ReactNode } from "react";
import { ScreenHeader } from "./ScreenHeader.tsx";

export function LegalDocument({
  title,
  updated,
  children,
}: {
  title: string;
  updated: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title={title} />
      <article className="px-safe-or-5 pb-safe-offset-8 container flex flex-col gap-7 pt-1 leading-relaxed [overflow-wrap:anywhere] text-neutral-700 dark:text-neutral-300">
        <p className="-mb-4 text-sm font-medium text-neutral-600 dark:text-neutral-400">
          {updated}
        </p>
        {children}
      </article>
    </div>
  );
}
