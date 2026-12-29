import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { Button } from "@trizum/ui/Button";
import {
  ModalSheet,
  ModalSheetHeader,
  ModalSheetTitle,
  ModalSheetContent,
  ModalSheetSection,
} from "@trizum/ui/ModalSheet";
import type { BalancesByParticipant, SimplifiedTransaction } from "#src/models/expense.ts";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import { BalanceItem } from "./BalanceItem.tsx";
import { SettlementGuide } from "./SettlementGuide.tsx";

export type Explanation = "amount" | "guide" | SimplifiedTransaction;

export function BalanceExplanation({
  topic,
  balances,
  participantId,
  plan,
  onChange,
}: {
  topic: Explanation | undefined;
  balances: BalancesByParticipant;
  participantId: string;
  plan: SimplifiedTransaction[];
  onChange: (topic?: Explanation) => void;
}) {
  const { party } = useCurrentParty();
  const money = (value: number) => formatCurrencyAmount(value, party.currency, "$0.00");
  const stats = balances[participantId].stats;
  const close = () => onChange();

  const title =
    topic === "guide"
      ? t`How settling works`
      : topic === "amount"
        ? t`Why this amount?`
        : t`Why this payment?`;

  return (
    <ModalSheet
      aria-label={title}
      isOpen={!!topic}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      {topic === "guide" ? (
        <SettlementGuide onClose={close} />
      ) : (
        <>
          <ModalSheetHeader>
            <ModalSheetSection>
              <ModalSheetTitle className="text-xl">{title}</ModalSheetTitle>
            </ModalSheetSection>
          </ModalSheetHeader>
          <ModalSheetContent>
            <ModalSheetSection className="flex flex-col gap-4 py-2">
              {topic === "amount" ? (
                <>
                  <p>
                    <Trans>
                      These amounts include expenses and recorded payments with each person, before
                      the group is matched.
                    </Trans>
                  </p>
                  <div className="divide-y divide-neutral-950/5 rounded-3xl bg-neutral-100 px-4 dark:divide-white/10 dark:bg-neutral-800">
                    {Object.entries(stats.diffs)
                      .filter(([, d]) => d.diffUnsplitted !== 0)
                      .map(([id, d]) => (
                        <div key={id} className="flex justify-between gap-2 py-3">
                          <span className="truncate">{party.participants[id]?.name}</span>
                          <span className="font-semibold tabular-nums">
                            {d.diffUnsplitted > 0 ? "+" : ""}
                            {money(d.diffUnsplitted)}
                          </span>
                        </div>
                      ))}
                    <div className="flex justify-between py-3 font-semibold">
                      <Trans>Balance</Trans>
                      <span>{money(stats.balance)}</span>
                    </div>
                  </div>
                  <p>
                    <Trans>
                      The group totals decide who pays whom. The names can be different.
                    </Trans>
                  </p>
                </>
              ) : topic ? (
                <Match topic={topic} balances={balances} plan={plan} />
              ) : null}
              <Button color="neutral" onPress={() => onChange("guide")}>
                <Trans>How settling works</Trans>
              </Button>
            </ModalSheetSection>
          </ModalSheetContent>
        </>
      )}
    </ModalSheet>
  );
}

function Match({
  topic,
  balances,
  plan,
}: {
  topic: SimplifiedTransaction;
  balances: BalancesByParticipant;
  plan: SimplifiedTransaction[];
}) {
  const { party } = useCurrentParty();
  const { fromId, toId, amount } = topic;
  let owed = -balances[fromId]?.stats.balance;
  let due = balances[toId]?.stats.balance;

  for (const payment of plan) {
    if (payment.fromId === fromId && payment.toId === toId && payment.amount === amount) {
      const from = party.participants[fromId].name;
      const to = party.participants[toId].name;
      const max = Math.max(owed, due);
      const money = (value: number) => formatCurrencyAmount(value, party.currency, "$0.00");
      const value = money(-amount);
      const owes = money(owed);
      const receives = money(due);

      return (
        <>
          <p>
            <Trans>
              We match people who owe money with people who should get money back, even if they
              never shared a bill.
            </Trans>
          </p>
          <div>
            <BalanceItem name={from} amount={money(-owed)} ratio={-owed / max} />
            <BalanceItem name={to} amount={money(due)} ratio={due / max} />
          </div>
          <p>
            <Trans>
              At this step, {from} owes {owes} and {to} is due {receives}. The smaller amount is{" "}
              {value}.
            </Trans>
          </p>
          <p className="text-neutral-600 dark:text-neutral-400">
            <Trans>
              After each payment we match the updated balances again. The next person can change.
            </Trans>
          </p>
        </>
      );
    }

    if (payment.fromId === fromId) owed += payment.amount;

    if (payment.toId === toId) due += payment.amount;
  }

  return (
    <p>
      <Trans>Balances changed. Check the latest suggestions.</Trans>
    </p>
  );
}
