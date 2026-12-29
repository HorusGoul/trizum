import { toast } from "sonner";
import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans, Plural } from "@lingui/react/macro";
import { Icon } from "@trizum/ui/Icon";
import { IconButton } from "@trizum/ui/IconButton";
import { RowButton } from "@trizum/ui/RowButton";
import { Button } from "@trizum/ui/Button";
import { CardButton } from "@trizum/ui/CardButton";
import {
  ModalSheet,
  ModalSheetHeader,
  ModalSheetTitle,
  ModalSheetDescription,
  ModalSheetContent,
} from "@trizum/ui/ModalSheet";
import { useState, useEffect, type ReactNode } from "react";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { useTimeline } from "#src/hooks/useTimeline.ts";
import { trackEvent } from "#src/lib/analytics.ts";
import { getExpenseTotalAmount, type Expense } from "#src/models/expense.ts";
import type { Party } from "#src/models/party.ts";
import type { ExpenseTimelineEntry, TimelineRow, TimelineEntry } from "#src/models/timeline.ts";
import {
  actorName,
  participantName,
  money,
  original,
  restoredBy,
} from "#src/lib/timelineLabels.ts";
import { EditDiff } from "./TimelineDetails.tsx";

function useTimelineClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);

    return () => window.clearInterval(timer);
  }, []);

  return now;
}

function headline(party: Party, entry: TimelineEntry, scoped: boolean) {
  const actor = actorName(party, entry);
  const name = "name" in entry ? entry.name : "";

  switch (entry.type) {
    case "expense.created": {
      if (entry.transferKind === "settlement") {
        const amount = money(party, entry.totalAmount);
        const recipient = participantName(party, entry.participants[0]);
        const payer = participantName(party, Object.keys(entry.paidBy)[0]);

        return t`${payer} paid ${amount} to ${recipient}`;
      }

      return scoped ? t`${actor} created this expense` : t`${actor} added ${name}`;
    }

    case "expense.updated": {
      const title = scoped ? t`this expense` : name;

      return entry.coActorIds?.length
        ? t({ message: `${actor} edited ${title}`, context: "multiple editors" })
        : t`${actor} edited ${title}`;
    }

    case "expense.deleted":
      return scoped ? (
        t`${actor} deleted this expense`
      ) : (
        <Trans>
          {actor} deleted <s>{name}</s>
        </Trans>
      );
    case "expense.restored":
      return scoped ? t`${actor} restored this expense` : t`${actor} restored ${name}`;
    case "participant.joined":
      return t`${name} joined the party`;
    case "participant.added":
      return t`${actor} added ${name} to the party`;
    case "participant.archived":
      return t`${actor} archived ${name}`;
    case "participant.unarchived":
      return t`${actor} unarchived ${name}`;
    case "participant.renamed": {
      const previous = entry.previousName;

      return t`${actor} renamed ${previous} to ${name}`;
    }

    case "party.updated": {
      const next = entry.changes.name?.after;

      return next ? t`${actor} renamed the party to ${next}` : t`${actor} updated the party`;
    }
  }
}

function dot(entry: TimelineEntry) {
  switch (entry.type) {
    case "expense.deleted":
      return "bg-danger-500";
    case "expense.restored":
      return "bg-teal-600 dark:bg-teal-400";
    case "expense.created":
      return "bg-success-500";
    case "participant.renamed":
    case "party.updated":
      return "bg-warning-500";
    case "expense.updated":
      return Object.keys(entry.changes).every((key) => key.startsWith("photos"))
        ? "bg-accent-500"
        : "bg-warning-500";
    default:
      return "bg-accent-500";
  }
}

function delta(party: Party, entry: TimelineRow, restorer?: string, scoped = false) {
  switch (entry.type) {
    case "expense.created":
      return entry.transferKind === "settlement" ? null : (
        <>
          {money(party, entry.totalAmount)} ·{" "}
          <Plural value={entry.participants.length} one="1 share" other="Split # ways" />
        </>
      );
    case "expense.restored":
      return (
        <>
          <span className="text-teal-700 dark:text-teal-400">
            +{money(party, entry.totalAmount)}
          </span>{" "}
          · <Trans>Back in balances</Trans>
        </>
      );
    case "expense.deleted":
      return (
        <>
          <span className="text-danger-600 dark:text-danger-400">
            {money(party, -getExpenseTotalAmount(entry.snapshot))}
          </span>{" "}
          · {restorer ? t`Restored by ${restorer}` : scoped ? t`Deleted expense` : t`Tap to view`}
        </>
      );
    case "expense.updated": {
      const c = entry.changes;
      const parts: ReactNode[] = [];

      if (c.paidBy) {
        const from = getExpenseTotalAmount({ paidBy: c.paidBy.before });
        const to = getExpenseTotalAmount({ paidBy: c.paidBy.after });

        if (c.originalAmount)
          parts.push(
            <>
              <s>{original(c.originalAmount.before)}</s> →{" "}
              <strong className="font-medium text-neutral-950 dark:text-neutral-50">
                {original(c.originalAmount.after)}
              </strong>{" "}
              ({money(party, to)})
            </>,
          );
        else if (from !== to)
          parts.push(
            <>
              <s>{money(party, from)}</s> →{" "}
              <strong className="font-medium text-neutral-950 dark:text-neutral-50">
                {money(party, to)}
              </strong>
            </>,
          );
        else
          parts.push(
            t`Paid by` +
              " → " +
              Object.keys(c.paidBy.after)
                .map((id) => participantName(party, id))
                .join(", "),
          );
      } else if (c.originalAmount)
        parts.push(original(c.originalAmount.before) + " → " + original(c.originalAmount.after));

      if (c.shares) {
        const { before, after } = c.shares;
        const added = Object.keys(after).filter((id) => !before[id]);
        const removed = Object.keys(before).filter((id) => !after[id]);
        parts.push(
          ...added.map((id) => (
            <span key={id} className="text-success-700 dark:text-success-400">
              +{participantName(party, id)}
            </span>
          )),
          ...removed.map((id) => (
            <span key={id} className="text-danger-600 dark:text-danger-400">
              −{participantName(party, id)}
            </span>
          )),
        );

        if (!added.length && !removed.length) parts.push(t`Split changed`);
      }

      if (c.name) parts.push(c.name.before + " → " + c.name.after);

      if (c.photosAdded) parts.push(t`Photos added` + " +" + c.photosAdded.length);

      if (c.photosRemoved) parts.push(t`Photos removed` + " −" + c.photosRemoved.length);

      return parts.length
        ? parts.reduce((result, part) => (
            <>
              {result} · {part}
            </>
          ))
        : t`Tap to view`;
    }

    case "party.updated":
      return [entry.changes.symbol, entry.changes.description]
        .flatMap((field) => (field ? [(field.before || "—") + " → " + (field.after || "—")] : []))
        .join(" · ");
    default:
      return null;
  }
}

function RailItem({
  entry,
  party,
  restorer,
  onSelect,
  last,
}: {
  entry: TimelineRow;
  party: Party;
  restorer?: string;
  onSelect?: (entry: ExpenseTimelineEntry) => void;
  last: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const { i18n } = useLingui();
  const info = delta(party, entry, restorer, !onSelect);

  const content = (
    <span className="flex w-full items-start justify-between gap-2 py-2 pl-6 text-left text-sm">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {headline(party, entry, !onSelect)}
        {info && (
          <span className="block text-xs text-neutral-600 dark:text-neutral-400">
            {info}{" "}
            {entry.count > 1 && (
              <span className="rounded-full bg-neutral-950/5 px-1.5 dark:bg-white/10">
                {entry.count}×
              </span>
            )}
          </span>
        )}
      </span>
      <time
        className="shrink-0 text-xs leading-5 text-neutral-600 tabular-nums dark:text-neutral-400"
        dateTime={entry.at.toISOString()}
      >
        {i18n.date(entry.at, { hour: "numeric", minute: "2-digit" })}
      </time>
    </span>
  );

  const inline = !onSelect && entry.type === "expense.updated";

  return (
    <li className="relative">
      {!last && (
        <span className="absolute top-[18px] left-[5px] h-full w-[1.5px] bg-neutral-300 dark:bg-neutral-700" />
      )}
      <span className={`absolute top-[12.5px] left-0 size-[11px] rounded-full ${dot(entry)}`} />
      {"expenseId" in entry && (onSelect || inline) ? (
        <RowButton
          className="w-full rounded-xl"
          aria-expanded={inline ? expanded : undefined}
          onPress={() => (onSelect ? onSelect(entry) : setExpanded((value) => !value))}
        >
          {content}
        </RowButton>
      ) : (
        content
      )}
      {inline && expanded && (
        <div className="relative pb-2">
          <EditDiff entry={entry} />
        </div>
      )}
    </li>
  );
}

export function TimelineRail({
  rows,
  party,
  onSelect,
  restored,
}: {
  rows: TimelineRow[];
  party: Party;
  onSelect?: (entry: ExpenseTimelineEntry) => void;
  restored: Map<string, string>;
}) {
  const { i18n } = useLingui();
  const today = new Date(useTimelineClock());
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const groups = new Map<string, TimelineRow[]>();

  for (const row of rows) {
    const key = row.at.toDateString();
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }

  return [...groups].map(([key, items]) => (
    <section key={key} className="mt-3">
      <h2 className="mb-1 text-xs font-medium tracking-wide text-neutral-600 uppercase dark:text-neutral-400">
        {key === today.toDateString()
          ? t`Today`
          : key === yesterday.toDateString()
            ? t`Yesterday`
            : i18n.date(items[0].at, { dateStyle: "medium" })}
      </h2>
      <ol>
        {items.map((entry, index) => (
          <RailItem
            key={entry.id}
            entry={entry}
            last={index === items.length - 1}
            party={party}
            restorer={restored.get(entry.id)}
            onSelect={onSelect}
          />
        ))}
      </ol>
    </section>
  ));
}

export function TimelineSheet({
  expandOnScroll,
  title,
  subtitle,
  children,
  open,
  close,
}: {
  expandOnScroll?: boolean;
  title: string;
  subtitle: ReactNode;
  children: ReactNode;
  open: boolean;
  close: () => void;
}) {
  return (
    <ModalSheet
      expandOnScroll={expandOnScroll}
      isOpen={open}
      onOpenChange={(value) => {
        if (!value) close();
      }}
    >
      <ModalSheetHeader>
        <div className="flex items-center justify-between gap-2 px-4">
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <ModalSheetTitle className="text-xl">{title}</ModalSheetTitle>
            <ModalSheetDescription>{subtitle}</ModalSheetDescription>
          </div>
          <IconButton icon="lucide.x" aria-label={t`Close`} onPress={close} />
        </div>
      </ModalSheetHeader>
      <ModalSheetContent>
        <div className="px-4 pt-2">{children}</div>
      </ModalSheetContent>
    </ModalSheet>
  );
}

export function ExpenseTimeline({ expense }: { expense: Expense }) {
  const { party } = useCurrentParty();

  return <ExpenseHistory expense={expense} party={party} />;
}

export function ExpenseHistory({ expense, party }: { expense: Expense; party: Party }) {
  const { rows, hasMore, loadMore } = useTimeline(party, expense.id);
  const [open, setOpen] = useState(false);
  const now = useTimelineClock();
  const latest = rows[0];

  if (!latest && !hasMore && !open) return null;
  const count = rows.reduce((sum, row) => sum + row.count, 0);

  return (
    <>
      <CardButton
        className="flex min-h-12 w-full items-center gap-2 rounded-2xl px-4 py-2 text-left text-sm"
        onPress={() => {
          toast.dismiss("add-expense");
          toast.dismiss("update-expense");
          setOpen(true);
          trackEvent("expense_timeline_opened");
        }}
      >
        <Icon icon="lucide.history" width={18} height={18} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          {latest ? (
            <LatestEvent party={party} latest={latest} now={now} />
          ) : (
            <Trans>Timeline</Trans>
          )}
        </span>
        {count > 0 && (
          <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs dark:bg-neutral-800">
            {hasMore ? `${count}+` : count}
          </span>
        )}
      </CardButton>
      <TimelineSheet
        expandOnScroll
        title={t`Timeline`}
        open={open}
        close={() => setOpen(false)}
        subtitle={
          hasMore ? (
            expense.name
          ) : (
            <>
              {expense.name} · <Plural value={count} one="# event" other="# events" />
            </>
          )
        }
      >
        <TimelineRail rows={rows} party={party} restored={restoredBy(rows, party)} />
        {hasMore && (
          <Button color="neutral" onPress={loadMore}>
            <Trans>Load older events</Trans>
          </Button>
        )}
      </TimelineSheet>
    </>
  );
}

function LatestEvent({ party, latest, now }: { party: Party; latest: TimelineRow; now: number }) {
  const { i18n } = useLingui();
  const actor = actorName(party, latest);
  const date = i18n.date(latest.at, { dateStyle: "medium" });
  const minutes = Math.max(0, Math.floor((now - latest.at.getTime()) / 60000));

  const time = new Intl.RelativeTimeFormat(i18n.locale, { numeric: "auto", style: "short" }).format(
    minutes < 60
      ? -minutes
      : minutes < 1440
        ? -Math.floor(minutes / 60)
        : -Math.floor(minutes / 1440),
    minutes < 60 ? "minute" : minutes < 1440 ? "hour" : "day",
  );

  return latest.type === "expense.created" ? (
    <Trans>
      Created {date} by {actor}
    </Trans>
  ) : latest.type === "expense.restored" ? (
    <Trans>
      Restored {time} by {actor}
    </Trans>
  ) : (
    <Trans>
      Edited {time} by {actor}
    </Trans>
  );
}
