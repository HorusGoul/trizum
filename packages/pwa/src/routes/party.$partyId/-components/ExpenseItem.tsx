import { useId, useRef } from "react";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useNavigate } from "@trizum/router";
import { CardLink } from "@trizum/ui/CardLink";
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
}: {
  partyId: string;
  expense: Expense;
  onDelete: (expenseId: string) => void;
}) {
  const { party } = useParty(partyId);
  const { viewingParticipant: participant, isViewingAsOther } = useViewingParticipant();
  const name = participant.name;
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
    <ItemActions
      label={t`Expense actions`}
      itemLabelId={titleId}
      title={expense.name}
      longPressDescription={t`Long press for expense actions`}
      placement="card"
      clearance="overlay"
      actions={actions}
      onCloseEnd={() => {
        const action = afterClose.current;
        afterClose.current = null;
        action?.();
      }}
    >
      <CardLink
        href={{
          to: "/party/$partyId/expense/$expenseId",
          params: {
            partyId,
            expenseId: expense.id,
          },
        }}
        className="min-h-24 items-stretch gap-0 px-5 py-4 data-[focus-visible]:-outline-offset-2"
      >
        <div className="flex flex-1 flex-col">
          <span id={titleId} className="font-medium">
            {expense.name}
          </span>
        </div>

        <div className="flex min-w-0 flex-col text-end wrap-anywhere">
          <CurrencyText
            amount={expense.originalAmount?.amount ?? getExpenseTotalAmount(expense)}
            currency={expense.originalAmount?.currency ?? party.currency}
            className="font-medium"
          />
          {expense.originalAmount ? (
            <CurrencyText
              amount={getExpenseTotalAmount(expense)}
              currency={party.currency}
              className="text-sm text-neutral-600 dark:text-neutral-400"
              variant="inherit"
            />
          ) : null}
          <span className="text-sm text-neutral-600 dark:text-neutral-400">
            {expense.paidAt.toLocaleDateString()}
          </span>
          <span className="text-sm">
            {isViewingAsOther ? (
              <Trans>Impact on {name}&apos;s balance:</Trans>
            ) : (
              <Trans>Impact on my balance:</Trans>
            )}
            &nbsp;
            <CurrencyText
              amount={getImpactOnBalanceForUser(expense, participant.id)}
              currency={party.currency}
              variant="diff"
            />
          </span>
        </div>
      </CardLink>
    </ItemActions>
  );
}
