import type { CurrencyCode } from "#src/lib/money.ts";
import { useId, useRef, useState } from "react";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useNavigate } from "@trizum/router";
import { RowLink } from "@trizum/ui/RowLink";
import { cn } from "@trizum/ui/utils";
import { useLingui } from "@lingui/react";
import { ItemActions, type ItemAction } from "@trizum/ui/ItemActions";
import { getDuplicateExpenseLink } from "#src/lib/duplicateExpense.ts";
import { canEditExpense } from "#src/lib/expenseEditor.ts";
import { CurrencyText } from "#src/components/CurrencyText.js";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";
import { useParty } from "#src/hooks/useParty.js";
import {
  getExpenseTotalAmount,
  getImpactOnBalanceForUser,
  type Expense,
} from "#src/models/expense.js";

export function ExpenseItem({
  partyId,
  expense,
  onDelete,
  first,
  last,
}: {
  partyId: string;
  expense: Expense;
  onDelete: (expenseId: string) => void;
  first: boolean;
  last: boolean;
}) {
  const { party } = useParty(partyId);

  const {
    currentParticipant,
    viewingParticipant: participant,
    isViewingAsOther,
  } = useViewingParticipant();

  const { i18n } = useLingui();
  const name = participant.name;
  const payers = Object.keys(expense.paidBy);
  const payerNames = payers.map((id) => party.participants[id]?.name).join(", ");
  const impact = getImpactOnBalanceForUser(expense, participant.id);
  const date = expense.paidAt;
  const [currentYear] = useState(() => new Date().getFullYear());
  const titleId = useId();
  const navigate = useNavigate();
  const duplicateLink = getDuplicateExpenseLink(partyId, expense);

  // Let the sheet finish closing before the stack hides this screen or a dialog takes focus.
  const afterClose = useRef<(() => void) | null>(null);

  function whenClosed(action: () => void) {
    return () => {
      afterClose.current = action;
    };
  }

  const editAction: ItemAction = {
    key: "edit",
    icon: "lucide.pencil",
    label: t`Edit`,
    onAction: whenClosed(
      () =>
        void navigate({
          to: "/party/$partyId/expense/$expenseId/edit",
          params: { partyId, expenseId: expense.id },
        }),
    ),
  };

  const actions: ItemAction[] = [
    ...(canEditExpense(expense) ? [editAction] : []),
    ...(duplicateLink
      ? [
          {
            key: "duplicate",
            icon: "lucide.copy" as const,
            label: t`Duplicate`,
            onAction: whenClosed(() => void navigate(duplicateLink)),
          },
        ]
      : []),
    {
      key: "delete",
      icon: "lucide.trash",
      label: t`Delete`,
      tone: "danger",
      onAction: whenClosed(() => onDelete(expense.id)),
    },
  ];

  return (
    <>
      {first && (
        <div className="flex items-baseline justify-between gap-2 px-1.5 pt-4 pb-2 text-sm font-medium text-neutral-600 dark:text-neutral-400">
          <h2 className="shrink-0">
            {i18n.date(date, {
              weekday: "short",
              day: "numeric",
              month: "short",
              year: date.getFullYear() === currentYear ? undefined : "numeric",
            })}
          </h2>
          <span className="truncate text-end text-xs">
            {isViewingAsOther ? (
              <Trans>Total / {name}’s impact</Trans>
            ) : (
              <Trans>Total / My impact</Trans>
            )}
          </span>
        </div>
      )}
      <ItemActions
        className={cn(
          "surface overflow-hidden",
          first && "rounded-t-3xl",
          last && "rounded-b-3xl",
          !first &&
            "before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-neutral-950/5 dark:before:bg-white/10",
        )}
        label={t`Expense actions`}
        itemLabelId={titleId}
        title={expense.name}
        longPressDescription={t`Long press for expense actions`}
        placement="row"
        clearance="overlay"
        actions={actions}
        onCloseEnd={() => {
          const action = afterClose.current;
          afterClose.current = null;
          action?.();
        }}
      >
        <RowLink
          href={{
            to: "/party/$partyId/expense/$expenseId",
            params: {
              partyId,
              expenseId: expense.id,
            },
          }}
          className="flex min-h-16 items-center gap-3 px-4 py-2.5"
        >
          <ExpenseRowContent
            expense={expense}
            currency={party.currency}
            titleId={titleId}
            paidByMe={payers.length === 1 && payers[0] === currentParticipant.id}
            payerNames={payerNames}
            dateLabel={i18n.date(date)}
            impact={impact}
            name={name}
            isViewingAsOther={isViewingAsOther}
          />
        </RowLink>
      </ItemActions>
    </>
  );
}

export function ExpenseRowContent({
  expense,
  currency,
  titleId,
  paidByMe,
  payerNames,
  dateLabel,
  impact,
  name,
  isViewingAsOther,
}: {
  expense: Expense;
  currency: CurrencyCode;
  titleId?: string;
  paidByMe?: boolean;
  payerNames: string;
  dateLabel?: string;
  impact: number;
  name: string;
  isViewingAsOther: boolean;
}) {
  return (
    <>
      {" "}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span id={titleId} className="truncate font-semibold tracking-tight">
          {expense.name}
        </span>
        <span className="truncate text-sm text-neutral-600 dark:text-neutral-400">
          {paidByMe ? <Trans>Paid by you</Trans> : <Trans>Paid by {payerNames}</Trans>}
        </span>
        {dateLabel && <span className="sr-only">{dateLabel}</span>}
      </span>
      <span className="flex max-w-[55%] flex-col gap-0.5 text-end font-semibold wrap-anywhere tabular-nums">
        <CurrencyText
          amount={expense.originalAmount?.amount ?? getExpenseTotalAmount(expense)}
          currency={expense.originalAmount?.currency ?? currency}
          className="tracking-tight"
        />
        {expense.originalAmount ? (
          <CurrencyText
            amount={getExpenseTotalAmount(expense)}
            currency={currency}
            className="text-sm font-normal text-neutral-600 dark:text-neutral-400"
            variant="inherit"
          />
        ) : null}
        <span className="text-sm">
          <span className="sr-only">
            {isViewingAsOther ? (
              <Trans>Impact on {name}&apos;s balance:</Trans>
            ) : (
              <Trans>Impact on my balance:</Trans>
            )}
          </span>
          <span className={cn(impact > 0 && "text-success-600 dark:text-success-400")}>
            {impact > 0 ? "+" : null}
            <CurrencyText amount={impact} currency={currency} variant="diff" />
          </span>
        </span>
      </span>
    </>
  );
}
