import { CurrencyText } from "#src/components/CurrencyText.tsx";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import type { Expense } from "#src/models/expense.ts";

export function Amount({
  amount,
  originalAmount,
}: { amount: number } & Pick<Expense, "originalAmount">) {
  const { party } = useCurrentParty();

  return (
    <div className="flex max-w-full flex-col gap-1 [overflow-wrap:anywhere] tabular-nums">
      <CurrencyText
        amount={originalAmount?.amount ?? amount}
        currency={originalAmount?.currency ?? party.currency}
        className="text-[clamp(2rem,11vw,3rem)] leading-tight font-bold tracking-tight"
      />
      {originalAmount && (
        <CurrencyText
          amount={amount}
          currency={party.currency}
          className="text-xl font-medium text-neutral-600 dark:text-neutral-400"
          variant="inherit"
        />
      )}
    </div>
  );
}
