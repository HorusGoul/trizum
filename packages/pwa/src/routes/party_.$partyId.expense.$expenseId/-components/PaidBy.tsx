import { t } from "@lingui/core/macro";
import { CurrencyText } from "#src/components/CurrencyText.tsx";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import type { Expense } from "#src/models/expense.js";
import { ExpenseParticipant } from "./ExpenseParticipant.tsx";

export function PaidBy({ paidBy }: Pick<Expense, "paidBy">) {
  const { party } = useCurrentParty();
  const payers = Object.entries(paidBy);

  return (
    <dl className="flex flex-col gap-2">
      <dt className="px-1 text-sm font-medium text-neutral-600 dark:text-neutral-400">{t`Paid by`}</dt>
      <dd className="surface rounded-3xl">
        <ul className="divide-y divide-neutral-950/5 dark:divide-white/10">
          {payers.map(([id, amount]) => (
            <ExpenseParticipant key={id} participant={party.participants[id]}>
              {payers.length > 1 && <CurrencyText amount={amount} currency={party.currency} />}
            </ExpenseParticipant>
          ))}
        </ul>
      </dd>
    </dl>
  );
}
