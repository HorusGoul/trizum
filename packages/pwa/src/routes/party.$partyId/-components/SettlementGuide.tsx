import { useState } from "react";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import {
  ModalSheetHeader,
  ModalSheetTitle,
  ModalSheetContent,
  ModalSheetSection,
} from "@trizum/ui/ModalSheet";
import {
  calculateBalancesByParticipant,
  simplifyBalanceTransactions,
  getImpactOnBalanceForUser,
  type Expense,
} from "#src/models/expense.ts";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import { ExpenseRowContent } from "./ExpenseItem.tsx";
import { BalanceItem } from "./BalanceItem.tsx";

const names = ["Alex", "Maya", "Sofia", "Leo"];

function bill(id: string, payer: string, amount: number, sharedBy: string[]): Expense {
  return {
    id,
    name: id,
    paidAt: new Date(0),
    paidBy: { [payer]: amount },
    shares: Object.fromEntries(sharedBy.map((person) => [person, { type: "divide", value: 1 }])),
    photos: [],
    __hash: id,
  };
}

const bills = [
  bill("lodging", "Sofia", 18000, ["Sofia", "Maya", "Leo"]),
  bill("dinner", "Leo", 12000, names),
  bill("taxi", "Maya", 4000, ["Alex", "Maya"]),
  bill("concert", "Leo", 6000, ["Alex", "Leo"]),
];

const balances = calculateBalancesByParticipant(
  bills,
  Object.fromEntries(names.map((id) => [id, { id, name: id }])),
);

const plan = simplifyBalanceTransactions(balances);
const max = Math.max(...names.map((name) => Math.abs(balances[name].stats.balance)));
const money = (value: number) => formatCurrencyAmount(value, "USD", "$0.00");

export function SettlementGuide({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(-1);

  if (step < 0)
    return (
      <>
        <ModalSheetHeader>
          <ModalSheetSection>
            <ModalSheetTitle className="text-2xl tracking-tight">
              <Trans>How settling works</Trans>
            </ModalSheetTitle>
          </ModalSheetSection>
        </ModalSheetHeader>
        <ModalSheetContent>
          <ModalSheetSection className="flex flex-col gap-2 py-2">
            <p className="text-pretty">
              <Trans>
                Imagine Alex, Maya, Sofia and Leo go on a trip. Sofia pays for lodging, but Alex
                stays elsewhere. Why might Alex still pay Sofia?
              </Trans>
            </p>
            <p className="mb-3 text-sm text-neutral-600 dark:text-neutral-400">
              <Trans>Follow the example step by step. Nothing changes in your party.</Trans>
            </p>
            <Button size="lg" color="accent" onPress={() => setStep(0)}>
              <Trans>Start example</Trans>
            </Button>
            <Button color="transparent" onPress={onClose}>
              <Trans>Skip</Trans>
            </Button>
          </ModalSheetSection>
        </ModalSheetContent>
      </>
    );

  const titles = [
    t`What did Alex share?`,
    t`Why does Alex owe $80?`,
    t`Who goes first?`,
    t`Why pay Sofia?`,
    t`Why is Sofia still first?`,
    t`What’s left for Leo?`,
    t`Is everyone settled?`,
  ];

  const descriptions = [
    t`Alex skipped lodging, split dinner four ways and shared the taxi and concert with one other person each.`,
    t`Alex paid nothing up front. Dinner, the taxi and the concert add up to $30 + $20 + $30 = $80.`,
    t`We sort each side once. Alex owes the most and Sofia has the most to get back. We keep this order for the whole plan.`,
    t`Alex can cover $80 of Sofia’s $90, even though Alex skipped lodging. We use the smaller amount.`,
    t`Alex is settled. We keep the original order, so Maya covers Sofia’s last $10 before moving on to Leo.`,
    t`Maya still owes $60 and Leo needs $60. This payment brings them both to zero.`,
    t`All four balances reached zero. This example didn’t change your party.`,
  ];

  const labels = [t`Lodging`, t`Dinner`, t`Taxi`, t`Concert`];
  const number = step + 1;
  const last = step === titles.length - 1;
  const current = plan[step - 3];
  const matchAmount = current && money(-current.amount);
  // Advance through one fixed plan. Recording a real payment creates a new plan.
  const remaining = Object.fromEntries(names.map((name) => [name, balances[name].stats.balance]));

  for (const tx of plan.slice(0, Math.max(0, step - 3))) {
    remaining[tx.fromId] -= tx.amount;
    remaining[tx.toId] += tx.amount;
  }

  return (
    <>
      <ModalSheetHeader>
        <ModalSheetSection aria-live="polite" aria-atomic="true">
          <p className="mb-1 text-sm font-medium text-neutral-600 dark:text-neutral-400">
            <Trans>Example · Step {number} of 7</Trans>
          </p>
          <ModalSheetTitle className="text-2xl tracking-tight">{titles[step]}</ModalSheetTitle>
          <p className="mt-2 text-pretty">{descriptions[step]}</p>
        </ModalSheetSection>
      </ModalSheetHeader>
      <ModalSheetContent>
        <ModalSheetSection className="flex flex-col gap-2 py-2">
          {step < 2 ? (
            <div className="mb-2">
              <div className="flex items-baseline justify-between gap-2 px-1.5 pb-2 text-sm font-medium text-neutral-600 dark:text-neutral-400">
                <Trans>Four bills</Trans>
                <span className="text-end text-xs">
                  <Trans>Total / Alex’s impact</Trans>
                </span>
              </div>
              <div className="divide-y divide-neutral-950/5 rounded-3xl bg-neutral-100 dark:divide-white/10 dark:bg-neutral-800">
                {bills.map((expense, index) => (
                  <div key={expense.id} className="flex min-h-16 items-center gap-3 px-4 py-2.5">
                    <ExpenseRowContent
                      expense={{ ...expense, name: labels[index] }}
                      currency="USD"
                      payerNames={Object.keys(expense.paidBy)[0]}
                      impact={getImpactOnBalanceForUser(expense, "Alex")}
                      name="Alex"
                      isViewingAsOther
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="my-3">
              {names.map((name) => {
                const amount = remaining[name];

                return (
                  <BalanceItem
                    key={name}
                    name={name}
                    amount={
                      <>
                        {amount > 0 ? "+" : ""}
                        {money(amount)}
                      </>
                    }
                    negative={balances[name].stats.balance < 0}
                    ratio={amount / max}
                    settled={amount === 0}
                    highlight={current?.fromId === name || current?.toId === name}
                  />
                );
              })}
            </div>
          )}
          <Button size="lg" color="accent" onPress={() => (last ? onClose() : setStep(step + 1))}>
            {last ? t`Done` : current ? t`Match ${matchAmount}` : t`Next`}
          </Button>
          <Button
            color="transparent"
            onPress={() => (step === 0 ? onClose() : setStep(last ? 0 : step - 1))}
          >
            {last ? t`Replay example` : step === 0 ? t`Skip` : t`Back`}
          </Button>
        </ModalSheetSection>
      </ModalSheetContent>
    </>
  );
}
