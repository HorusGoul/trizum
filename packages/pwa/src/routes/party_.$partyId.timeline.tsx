import { resolveExpenseChunkId } from "#src/lib/expenseChunk.ts";
import { partyParent } from "#src/lib/routeParents.ts";
import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { createFileRoute, useNavigate } from "@trizum/router";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { useState } from "react";
import { toast } from "sonner";
import { BackButton } from "#src/components/BackButton.tsx";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { guardParticipatingInParty } from "#src/lib/guards.ts";
import { TimelineRail, TimelineSheet } from "#src/components/Timeline.tsx";
import { actorName, restoredBy } from "#src/lib/timelineLabels.ts";
import { filterTimeline, type TimelineFilter } from "#src/lib/timelineFilter.ts";
import { DeletedDetails, EditDiff } from "#src/components/TimelineDetails.tsx";
import { useTimeline } from "#src/hooks/useTimeline.ts";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { useRepo } from "#src/lib/automerge/useRepo.ts";
import { useSuspenseDocument } from "#src/lib/automerge/suspense-hooks.ts";
import { findExpenseById } from "#src/models/expense.ts";
import type { PartyExpenseChunk } from "#src/models/party.ts";
import type { ExpenseTimelineEntry } from "#src/models/timeline.ts";
import { trackEvent } from "#src/lib/analytics.ts";

export const Route = createFileRoute("/party_/$partyId/timeline")({
  parent: partyParent,
  component: PartyTimeline,
  pendingComponent: PartyPendingComponent,
  loader: async ({ context, params: { partyId }, location }) => {
    await guardParticipatingInParty(partyId, context, location);
  },
});

function EmptyTimeline() {
  return (
    <div className="my-auto py-6 text-sm text-neutral-600 dark:text-neutral-400">
      <div className="surface rounded-3xl p-5">
        <span className="mb-3 flex size-11 items-center justify-center rounded-full bg-neutral-100 dark:bg-neutral-800">
          <Icon icon="lucide.history" width={20} height={20} />
        </span>
        <h2 className="mb-2 text-lg font-medium text-neutral-950 dark:text-neutral-50">
          <Trans>No timeline events yet</Trans>
        </h2>
        <p>
          <Trans>Changes will appear here as your group updates this party.</Trans>
        </p>
        <ul className="mt-4 space-y-2">
          {[
            ["bg-success-500", t`New expenses and settlements`],
            ["bg-warning-500", t`Amount, payer and split edits`],
            ["bg-danger-500", t`Deleted expenses you can restore`],
            ["bg-accent-500", t`New members and party changes`],
          ].map(([color, label]) => (
            <li key={color} className="flex items-center gap-2">
              <span className={`size-2 shrink-0 rounded-full ${color}`} />
              {label}
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-4 px-1 text-xs">
        <Trans>
          Older expenses only appear here once they change. Past activity won’t be added.
        </Trans>
      </p>
    </div>
  );
}

function PartyTimeline() {
  const { party } = useCurrentParty();
  const { rows, hasMore, loadMore } = useTimeline(party);
  const [filter, setFilter] = useState<TimelineFilter>("all");

  const [selected, setSelected] = useState<{
    entry: ExpenseTimelineEntry;
    chunkId: PartyExpenseChunk["id"];
  }>();

  const repo = useRepo();
  const navigate = useNavigate();
  const restored = restoredBy(rows, party);

  const filters: [TimelineFilter, string][] = [
    ["all", t`All`],
    ["payments", t`Payments`],
    ["edits", t`Edits`],
    ["deleted", t`Deleted`],
    ["people", t`People`],
  ];

  const filtered = filterTimeline(rows, filter);

  function openExpense(expenseId: string) {
    setSelected(undefined);
    void navigate({
      to: "/party/$partyId/expense/$expenseId",
      params: { partyId: party.id, expenseId },
    });
  }

  async function select(entry: ExpenseTimelineEntry) {
    try {
      const chunkId = await resolveExpenseChunkId(repo, party, entry.expenseId);

      if (entry.type === "expense.created" || entry.type === "expense.restored") {
        const chunk = await repo.find<PartyExpenseChunk>(chunkId);

        if (findExpenseById(chunk.doc().expenses, entry.expenseId)[0])
          return openExpense(entry.expenseId);
      }

      setSelected({ entry, chunkId });
    } catch {
      toast.error(t`This expense is no longer available.`);
    }
  }

  return (
    <div className="flex h-dvh flex-col overflow-y-auto overscroll-y-contain bg-neutral-100 dark:bg-black">
      <div className="mt-safe container flex h-16 shrink-0 items-center px-2">
        <BackButton />
        <h1 className="px-4 text-xl font-medium">
          <Trans>Timeline</Trans>
        </h1>
      </div>
      <div className="pb-safe-offset-6 container flex flex-1 flex-col px-4">
        {rows.length === 0 && !hasMore ? (
          <EmptyTimeline />
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5">
              {filters.map(([key, label]) => (
                <div key={key} className="surface rounded-full">
                  <Button
                    size="sm"
                    color={key === filter ? "accent" : "transparent"}
                    aria-pressed={key === filter}
                    onPress={() => setFilter(key)}
                    className="w-auto px-3"
                  >
                    {label}
                  </Button>
                </div>
              ))}
            </div>
            <TimelineRail
              rows={filtered}
              party={party}
              restored={restored}
              onSelect={(entry) => void select(entry)}
            />
            {!filtered.length && (
              <output className="my-6 text-center text-sm">
                {hasMore ? (
                  <Trans>No matches in the events loaded so far</Trans>
                ) : (
                  <Trans>No matching events</Trans>
                )}
              </output>
            )}
          </>
        )}
        {hasMore && (
          <Button color="neutral" onPress={loadMore}>
            <Trans>Load older events</Trans>
          </Button>
        )}
      </div>
      {selected && (
        <EventSheet
          entry={selected.entry}
          chunkId={selected.chunkId}
          restorer={restored.get(selected.entry.id)}
          close={() => setSelected(undefined)}
          openExpense={openExpense}
        />
      )}
    </div>
  );
}

function EventSheet({
  chunkId,
  entry,
  restorer,
  close,
  openExpense,
}: {
  chunkId: PartyExpenseChunk["id"];
  entry: ExpenseTimelineEntry;
  restorer?: string;
  close: () => void;
  openExpense: (id: string) => void;
}) {
  const { party, restoreExpense } = useCurrentParty();
  const { i18n } = useLingui();
  const [chunk] = useSuspenseDocument<PartyExpenseChunk>(chunkId);
  const expense = chunk && findExpenseById(chunk.expenses, entry.expenseId)[0];

  return (
    <TimelineSheet
      title={entry.type === "expense.deleted" ? t`Deleted expense` : entry.name}
      subtitle={
        <>
          {actorName(party, entry)} ·{" "}
          {i18n.date(entry.at, { dateStyle: "medium", timeStyle: "short" })}
        </>
      }
      open
      close={close}
    >
      <div className="flex flex-col gap-4">
        {entry.type === "expense.updated" && <EditDiff entry={entry} />}
        {entry.type === "expense.deleted" && <DeletedDetails snapshot={entry.snapshot} />}
        {expense && restorer && (
          <p className="text-sm">
            <Trans>Restored by {restorer}</Trans>
          </p>
        )}
        {expense ? (
          <Button color="accent" onPress={() => openExpense(expense.id)}>
            <Trans>Open expense</Trans>
          </Button>
        ) : entry.type === "expense.deleted" && chunk ? (
          <Button
            color="accent"
            pressAction={async () => {
              try {
                if (await restoreExpense(entry.snapshot, { deletedEventId: entry.id }))
                  trackEvent("expense_restored");
                close();
              } catch {
                toast.error(t`Could not restore the expense`);
              }
            }}
          >
            <Trans>Restore expense</Trans>
          </Button>
        ) : (
          <p>
            <Trans>This expense is no longer available.</Trans>
          </p>
        )}
      </div>
    </TimelineSheet>
  );
}
