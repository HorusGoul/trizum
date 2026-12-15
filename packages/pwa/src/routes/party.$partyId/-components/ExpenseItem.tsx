import { useId } from "react";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useNavigate } from "@trizum/router";
import { CardLink } from "@trizum/ui/CardLink";
import { ItemActions } from "@trizum/ui/ItemActions";
import { getDuplicateExpenseLink } from "#src/lib/duplicateExpense.ts";
import { CurrencyText } from "#src/components/CurrencyText.js";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";
import { useParty } from "#src/hooks/useParty.js";
import {
  getExpenseTotalAmount,
  getImpactOnBalanceForUser,
  type Expense,
} from "#src/models/expense.js";

export function ExpenseItem({ partyId, expense }: { partyId: string; expense: Expense }) {
  const { party } = useParty(partyId);
  const { viewingParticipant: participant, isViewingAsOther } = useViewingParticipant();
  const name = participant.name;
  const titleId = useId();
  const navigate = useNavigate();
  const duplicateLink = getDuplicateExpenseLink(partyId, expense);

  const card = (
    <CardLink
      href={{
        to: "/party/$partyId/expense/$expenseId",
        params: {
          partyId,
          expenseId: expense.id,
        },
      }}
      className="min-h-24 items-stretch gap-0 px-5 py-4"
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
  );

  if (!duplicateLink) return card;

  return (
    <ItemActions
      key={expense.id}
      label={t`Expense actions`}
      itemLabelId={titleId}
      title={expense.name}
      longPressDescription={t`Long press for expense actions`}
      placement="card"
      actions={[
        {
          key: "duplicate",
          icon: "lucide.copy",
          label: t`Duplicate`,
          onAction: () => void navigate(duplicateLink),
        },
      ]}
    >
      {card}
    </ItemActions>
  );
}
