import { t } from "@lingui/core/macro";
import type { ReactNode } from "react";

export function DestinationList<T extends { id: string }>({
  items,
  suggested,
  otherHeading,
  children,
}: {
  items: T[];
  suggested: T[];
  otherHeading: string;
  children: (item: T) => ReactNode;
}) {
  function rows(entries: T[], heading?: string) {
    if (!entries.length) return null;

    return (
      <section aria-label={heading}>
        {heading && (
          <h3 className="mb-2 px-1 text-sm font-medium text-neutral-600 dark:text-neutral-400">
            {heading}
          </h3>
        )}
        <div className="surface divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10">
          {entries.map(children)}
        </div>
      </section>
    );
  }

  if (!suggested.length) return rows(items);
  const suggestedIds = new Set(suggested.map((item) => item.id));

  return (
    <div className="flex flex-col gap-5">
      {rows(suggested, t`Suggested`)}
      {rows(
        items.filter((item) => !suggestedIds.has(item.id)),
        otherHeading,
      )}
    </div>
  );
}
