import { CardLink } from "@trizum/ui/CardLink";
import type { ReactNode } from "react";
import { Icon } from "@trizum/ui/Icon";

export function PartySettingsLink({
  badge,
  description,
  partyId,
  title,
  to,
}: {
  badge: ReactNode;
  description: ReactNode;
  partyId: string;
  title: ReactNode;
  to:
    | "/party/$partyId/settings/details"
    | "/party/$partyId/settings/participants"
    | "/party/$partyId/settings/expense-templates";
}) {
  return (
    <CardLink href={{ to, params: { partyId } }} className="min-h-20 items-center gap-3 px-4 py-3">
      {badge}

      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="leading-tight font-medium">{title}</span>
        <span className="text-sm leading-snug text-neutral-600 dark:text-neutral-400">
          {description}
        </span>
      </span>

      <Icon
        icon="lucide.chevron-right"
        width={18}
        height={18}
        className="ml-2 shrink-0 text-neutral-400 dark:text-neutral-500"
      />
    </CardLink>
  );
}
