import { Trans } from "@lingui/react/macro";
import { Icon } from "@trizum/ui/Icon";
import type { MigrationData } from "#src/models/migration.ts";

export function PartySummary({ data }: { data: MigrationData }) {
  const members = Object.values(data.party.participants);

  const names = members
    .slice(0, 4)
    .map((member) => member.name)
    .join(", ");

  return (
    <div className="w-full rounded-3xl bg-neutral-100 px-5 py-4 text-left dark:bg-neutral-800">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">
          {data.party.name}
        </p>
        <span className="rounded-full bg-white px-2.5 py-1 text-sm font-medium dark:bg-neutral-700">
          {data.party.currency}
        </span>
      </div>
      <div className="my-4 h-px bg-neutral-950/10 dark:bg-white/10" />
      <div className="flex items-center gap-3">
        <Icon icon="lucide.users" className="size-5" />
        <span className="flex-1">
          <Trans>Participants</Trans>
        </span>
        <strong className="font-semibold tabular-nums">{members.length}</strong>
      </div>
      {names && (
        <p className="mt-1 pl-8 text-sm [overflow-wrap:anywhere] text-neutral-600 dark:text-neutral-400">
          {names}
          {members.length > 4 ? "…" : ""}
        </p>
      )}
      <div className="mt-4 flex items-center gap-3">
        <Icon icon="lucide.receipt-text" className="size-5" />
        <span className="flex-1">
          <Trans>Expenses</Trans>
        </span>
        <strong className="font-semibold tabular-nums">{data.expenses.length}</strong>
      </div>
    </div>
  );
}
