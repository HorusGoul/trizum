import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { Trans } from "@lingui/react/macro";
import { type ReactNode } from "react";
import {
  getImpactOnBalanceForUser,
  getExpenseTotalAmount,
  getExpenseUnitShares,
  type Expense,
  type ExpenseShare,
} from "#src/models/expense.ts";
import type { ExpenseTimelineEntry, ExpenseSnapshot } from "#src/models/timeline.ts";
import type { Party } from "#src/models/party.ts";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { participantName, money, original } from "#src/lib/timelineLabels.ts";

function Field({
  label,
  before,
  children,
}: {
  label: string;
  before?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap justify-between gap-x-3 text-sm [overflow-wrap:anywhere]">
      <span className="text-neutral-600 dark:text-neutral-400">{label}</span>
      <span className="ml-auto min-w-0 text-right">
        {before !== undefined && (
          <>
            <span className="text-neutral-600 line-through dark:text-neutral-400">{before}</span>{" "}
            →{" "}
          </>
        )}
        {children}
      </span>
    </div>
  );
}

function payers(party: Party, paidBy: Expense["paidBy"]) {
  return Object.entries(paidBy)
    .map(([id, value]) => participantName(party, id) + " (" + money(party, value) + ")")
    .join(", ");
}

function shareText(
  party: Party,
  share: ExpenseShare | undefined,
  value: number,
  currency: Expense["originalAmount"] | null | undefined,
) {
  if (!share) return "—";
  const amount = money(party, value);
  const weight = share.type === "divide" ? ` · ×${share.value}` : "";

  const fx =
    currency && share.originalAmount !== undefined
      ? " · " + original({ ...currency, amount: share.originalAmount })
      : "";

  return amount + weight + fx;
}

export function EditDiff({
  entry,
}: {
  entry: Extract<ExpenseTimelineEntry, { type: "expense.updated" }>;
}) {
  const { party, actorId } = useCurrentParty();

  return <EditFields party={party} actorId={actorId} entry={entry} />;
}

export function EditFields({
  party,
  actorId,
  entry,
}: {
  party: Party;
  actorId?: string;
  entry: Extract<ExpenseTimelineEntry, { type: "expense.updated" }>;
}) {
  const { i18n } = useLingui();
  const c = entry.changes;

  function financials(side: "before" | "after") {
    const paidBy = c.paidBy?.[side] ?? entry.payer;
    const shares = c.shares?.[side] ?? entry.split;

    if (!paidBy || !shares) return;
    const expense = { id: entry.expenseId, paidBy, shares };

    return {
      shares,
      units: getExpenseUnitShares(expense),
      impact: actorId ? getImpactOnBalanceForUser(expense, actorId) : undefined,
    };
  }

  const before = financials("before");
  const after = financials("after");
  const oldTotal = c.paidBy && getExpenseTotalAmount({ paidBy: c.paidBy.before });
  const total = c.paidBy && getExpenseTotalAmount({ paidBy: c.paidBy.after });

  return (
    <div className="flex w-full flex-col gap-2 rounded-2xl bg-neutral-100 p-3 dark:bg-neutral-800">
      {!Object.keys(c).length && <Trans>No net changes</Trans>}
      {c.name && (
        <Field label={t`Name`} before={c.name.before}>
          {c.name.after}
        </Field>
      )}
      {total !== undefined && oldTotal !== undefined && total !== oldTotal && (
        <Field label={t`Amount`} before={money(party, oldTotal)}>
          {money(party, total)}
        </Field>
      )}
      {c.originalAmount && (
        <Field label={t`Original amount`} before={original(c.originalAmount.before)}>
          {original(c.originalAmount.after)}
        </Field>
      )}
      {c.exchangeRate && (
        <Field label={t`Exchange rate`} before={c.exchangeRate.before ?? "—"}>
          {c.exchangeRate.after ?? "—"}
        </Field>
      )}
      {c.paidBy && (
        <Field label={t`Paid by`} before={payers(party, c.paidBy.before)}>
          {payers(party, c.paidBy.after)}
        </Field>
      )}
      {c.paidAt && (
        <Field
          label={t`Paid on`}
          before={i18n.date(c.paidAt.before, { dateStyle: "medium", timeStyle: "short" })}
        >
          {i18n.date(c.paidAt.after, { dateStyle: "medium", timeStyle: "short" })}
        </Field>
      )}
      {before &&
        after &&
        [...new Set([...Object.keys(before.shares), ...Object.keys(after.shares)])].map((id) => {
          const from = shareText(
            party,
            before.shares[id],
            before.units[id],
            c.originalAmount?.before,
          );

          const to = shareText(party, after.shares[id], after.units[id], c.originalAmount?.after);

          if (from === to) return null;

          return (
            <Field key={id} label={t`Split` + " · " + participantName(party, id)} before={from}>
              {to}
            </Field>
          );
        })}
      {c.photosAdded && <Field label={t`Photos added`}>{c.photosAdded.length}</Field>}
      {c.photosRemoved && <Field label={t`Photos removed`}>{c.photosRemoved.length}</Field>}
      {before?.impact !== undefined && after?.impact !== undefined && (
        <Field label={t`Your balance`} before={money(party, before.impact)}>
          {money(party, after.impact)}
        </Field>
      )}
    </div>
  );
}

export function DeletedDetails({ snapshot }: { snapshot: ExpenseSnapshot }) {
  const { party, actorId } = useCurrentParty();
  const { i18n } = useLingui();

  return (
    <div className="flex flex-col gap-2">
      <p className="font-medium [overflow-wrap:anywhere]">{snapshot.name}</p>
      <Field label={t`Amount`}>{money(party, getExpenseTotalAmount(snapshot))}</Field>
      {snapshot.originalAmount && (
        <Field label={t`Original amount`}>{original(snapshot.originalAmount)}</Field>
      )}
      <Field label={t`Paid by`}>{payers(party, snapshot.paidBy)}</Field>
      <Field label={t`Paid on`}>{i18n.date(snapshot.paidAt, { dateStyle: "medium" })}</Field>
      <Field label={t`Split`}>
        {Object.entries(getExpenseUnitShares(snapshot))
          .map(([id, value]) => participantName(party, id) + " (" + money(party, value) + ")")
          .join(", ")}
      </Field>
      {actorId && (
        <Field label={t`Your balance before deletion`}>
          {money(party, getImpactOnBalanceForUser(snapshot, actorId))}
        </Field>
      )}
      {(snapshot.transferKind === "cross-group-in" ||
        snapshot.transferKind === "cross-group-out") && (
        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          <Trans>Restoring only adds this party’s side of the transfer.</Trans>
        </p>
      )}
    </div>
  );
}
