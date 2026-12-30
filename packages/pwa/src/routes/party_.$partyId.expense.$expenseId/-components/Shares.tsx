import { ExpenseParticipant } from "./ExpenseParticipant.tsx";
import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { CurrencyText } from "#src/components/CurrencyText.tsx";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { getExpenseUnitShares, type Expense } from "#src/models/expense.js";
import { ExpenseSection } from "./ExpenseSection.tsx";

export function Shares(expense: Pick<Expense, "shares" | "paidBy" | "originalAmount">) {
  const { i18n } = useLingui();
  const unitAmounts = getExpenseUnitShares(expense);
  const { party } = useCurrentParty();

  return (
    <ExpenseSection title={t`Shares`}>
      <dd className="surface overflow-hidden rounded-3xl">
        <ul className="divide-y divide-neutral-950/5 dark:divide-white/10">
          {Object.entries(unitAmounts)
            .sort(([a], [b]) =>
              party.participants[a].name.localeCompare(party.participants[b].name, i18n.locale),
            )
            .map(([userId, amount]) => {
              const original =
                expense.originalAmount && expense.shares[userId].originalAmount != null
                  ? {
                      amount: expense.shares[userId].originalAmount,
                      currency: expense.originalAmount.currency,
                    }
                  : undefined;

              return (
                <ExpenseParticipant key={userId} participant={party.participants[userId]}>
                  <CurrencyText
                    amount={original?.amount ?? amount}
                    currency={original?.currency ?? party.currency}
                  />
                  {original ? (
                    <CurrencyText
                      amount={amount}
                      currency={party.currency}
                      className="text-sm font-normal text-neutral-600 dark:text-neutral-400"
                      variant="inherit"
                    />
                  ) : null}
                </ExpenseParticipant>
              );
            })}
        </ul>
      </dd>
    </ExpenseSection>
  );
}
