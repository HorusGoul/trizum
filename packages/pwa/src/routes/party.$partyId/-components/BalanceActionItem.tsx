import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { useNavigate } from "@trizum/router";
import { Button } from "@trizum/ui/Button";
import { RowButton } from "@trizum/ui/RowButton";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { useViewingParticipant } from "#src/hooks/useViewingParticipant.ts";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import type { SimplifiedTransaction } from "#src/models/expense.ts";

export function BalanceActionItem({
  fromId,
  toId,
  amount,
  onExplain,
}: SimplifiedTransaction & { onExplain: () => void }) {
  const { party } = useCurrentParty();
  const { currentParticipant: me, viewingParticipant: view } = useViewingParticipant();
  const navigate = useNavigate();
  const payer = fromId === me.id;
  const from = party.participants[fromId].name;
  const to = party.participants[toId].name;
  const mine = fromId === view.id || toId === view.id;
  const name = fromId === view.id ? to : from;
  const value = formatCurrencyAmount(Math.abs(amount), party.currency, "$0.00");

  return (
    <div data-testid="balance-action-card" className="flex min-h-16 items-center gap-2 px-3 py-2">
      <span
        aria-hidden="true"
        className="grid size-9 shrink-0 place-items-center rounded-full bg-neutral-100 font-semibold uppercase dark:bg-neutral-800"
      >
        {Array.from(name)[0]}
      </span>
      <RowButton
        className="flex min-w-0 flex-1 flex-col items-start rounded-xl py-1 text-left"
        onPress={onExplain}
      >
        <span className="w-full font-semibold wrap-anywhere">
          {!mine || view.id !== me.id ? (
            <>
              {from} → {to}
            </>
          ) : fromId === view.id ? (
            <Trans>To {to}</Trans>
          ) : (
            <Trans>From {from}</Trans>
          )}
        </span>
        <span className="text-accent-700 dark:text-accent-300 text-sm">
          {mine ? <Trans>Why {name}?</Trans> : <Trans>Why this payment?</Trans>}
        </span>
      </RowButton>
      {payer || toId === me.id ? (
        <Button
          color="accent"
          className="h-auto min-h-11 w-auto max-w-[52%] px-3 py-2 text-sm font-semibold wrap-anywhere whitespace-normal"
          onPress={() =>
            void navigate({
              to: "/party/$partyId/pay",
              params: { partyId: party.id },
              search: { fromId, toId, amount: Math.abs(amount) },
            })
          }
        >
          {payer ? t`Pay ${value}` : t`Received ${value}?`}
        </Button>
      ) : (
        <span className="max-w-[45%] font-semibold wrap-anywhere tabular-nums">{value}</span>
      )}
    </div>
  );
}
