import { ParticipantBadge } from "#src/components/ParticipantBadge.tsx";
import { t } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import { CurrencyText } from "#src/components/CurrencyText.tsx";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { getExpenseUnitShares, type Expense } from "#src/models/expense.js";
import { Icon } from "@trizum/ui/Icon";

export function Shares(expense: Pick<Expense, "shares" | "paidBy" | "originalAmount">) {
  const { i18n } = useLingui();
  const unitAmounts = getExpenseUnitShares(expense);
  const { party } = useCurrentParty();

  return (
    <dl className="flex flex-col gap-4">
      <dt className="flex items-center gap-2">
        <Icon icon="lucide.split" aria-hidden="true" />
        <span className="font-medium">{t`Shares`}</span>
      </dt>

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
                <li key={userId} className="flex justify-between px-4 py-3">
                  <span className="flex items-center gap-1 font-medium">
                    {party.participants[userId].name}

                    <ParticipantBadge participantId={userId} />
                  </span>
                  <span className="flex flex-col items-end">
                    <CurrencyText
                      amount={original?.amount ?? amount}
                      currency={original?.currency ?? party.currency}
                      className="font-semibold"
                    />
                    {original ? (
                      <CurrencyText
                        amount={amount}
                        currency={party.currency}
                        className="text-xs text-neutral-600 dark:text-neutral-400"
                        variant="inherit"
                      />
                    ) : null}
                  </span>
                </li>
              );
            })}
        </ul>
      </dd>
    </dl>
  );
}
