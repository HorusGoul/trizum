import { guardParticipatingInParty } from "#src/lib/guards.ts";
import { useId, useRef, useState } from "react";
import { CalculatorField } from "#src/components/CurrencyField.tsx";
import { useRouteCalculator } from "#src/components/useRouteCalculator.ts";
import { convertFromUnits, convertToUnits } from "#src/lib/expenses.ts";
import { formatCurrencyAmount } from "#src/lib/formatCurrencyAmount.ts";
import type { Party, PartyParticipant } from "#src/models/party.ts";
import { partyBalancesParent } from "#src/lib/routeParents.ts";
import { z } from "zod";
import { trackEvent } from "#src/lib/analytics.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";
import { RowButton } from "@trizum/ui/RowButton";
import { useCurrentParticipant } from "#src/hooks/useCurrentParticipant.ts";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { Alert, AlertDescription } from "@trizum/ui/Alert";
import { createFileRoute, useLocation, useNavigate, useRouter } from "@trizum/router";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { toast } from "sonner";
import { PaymentMethodItem } from "./-components/PaymentMethodItem.tsx";
import { getPaymentMethods } from "#src/lib/paymentMethods.ts";
import { paymentMethodTypes } from "#src/models/paymentMethod.ts";
import { usePartyBalances } from "#src/hooks/usePartyBalances.ts";
import { createSettlementExpense, simplifyBalanceTransactions } from "#src/models/expense.ts";
import { CashItem } from "./-components/CashItem.js";

interface PaySearchParams {
  fromId: string;
  toId: string;
  amount: number;
  calculator?: string;
}

export const Route = createFileRoute("/party_/$partyId/pay")({
  parent: partyBalancesParent,
  component: SettlementGuard,
  errorComponent: () => (
    <PaymentNotice message={t`Go back and try again from the balances list.`} />
  ),
  async loader({ context, params, location }) {
    await guardParticipatingInParty(params.partyId, context, location);
  },
  pendingComponent: PartyPendingComponent,
  validateSearch: (search): PaySearchParams => {
    const result = z
      .object({
        fromId: z.string().min(1),
        toId: z.string().min(1),
        amount: z.number().int().positive(),
        calculator: z.string().optional(),
      })
      .safeParse(search);

    if (!result.success) throw new Error(t`Missing search params`);

    return result.data;
  },
});

function SettlementGuard() {
  const { fromId, toId, amount } = Route.useSearch();
  const { party } = useCurrentParty();
  const me = useCurrentParticipant();

  const validPair =
    fromId !== toId &&
    party.participants[fromId]?.id === fromId &&
    party.participants[toId]?.id === toId;

  if (validPair && (me.id === fromId || me.id === toId))
    return <RouteComponent key={JSON.stringify([fromId, toId, amount])} />;

  return (
    <PaymentNotice
      message={
        validPair
          ? t`Only the payer or recipient can mark this debt as paid.`
          : t`This debt is no longer available`
      }
    />
  );
}

function PaymentNotice({ message }: { message: string }) {
  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title={t`Pay`} />
      <div className="container px-4 pt-4">
        <Alert variant="default">
          <Icon icon="lucide.badge-info" />
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      </div>
    </div>
  );
}

function RouteComponent() {
  const search = Route.useSearch();
  const { fromId, toId, amount: suggestedAmount } = search;
  const [amount, setAmount] = useState(suggestedAmount);
  const [isPending, setPending] = useState(false);
  const { party, addExpenseToParty } = useCurrentParty();
  const me = useCurrentParticipant();
  const descriptionId = useId();
  const [showInfo, setShowInfo] = useState(false);
  const recording = useRef(false);
  const balances = usePartyBalances(party.id);
  const from = party.participants[fromId];
  const to = party.participants[toId];
  const isFromMe = fromId === me.id;
  const navigate = useNavigate({ from: Route.fullPath });
  const router = useRouter();

  const { activeCalculatorId, openCalculator, closeCalculator } = useRouteCalculator({
    calculatorId: search.calculator,
    currentLocation: useLocation(),
    buildLocation: (options) =>
      router.buildLocation({
        ...options,
        from: Route.fullPath,
        search: { ...search, ...options.search },
      }),
    navigate: (options) => void navigate({ ...options, search: { ...search, ...options.search } }),
    history: router.history,
  });

  const current = simplifyBalanceTransactions(balances).some(
    (tx) => tx.fromId === fromId && tx.toId === toId && Math.abs(tx.amount) === suggestedAmount,
  );

  if (!current && !isPending) {
    return (
      <PaymentNotice
        message={t`This payment has changed. Go back to Balances to see the latest suggestions.`}
      />
    );
  }

  const fromName = from.name;
  const toName = to.name;

  const currency = party.currency;
  const maximum = formatCurrencyAmount(suggestedAmount, currency, "$0.00");

  const error =
    amount <= 0
      ? t`Amount must be greater than 0`
      : !Number.isSafeInteger(amount) || amount > suggestedAmount
        ? t`Enter an amount up to ${maximum}.`
        : undefined;

  const remaining = error
    ? undefined
    : formatCurrencyAmount(suggestedAmount - amount, currency, "$0.00");

  const isPartial = remaining !== undefined && amount < suggestedAmount;
  const paymentAmount = formatCurrencyAmount(amount, currency, "$0.00");
  const amountReady = !error && activeCalculatorId !== "amount";

  function onRecordPayment(paidAt: Date) {
    if (!amountReady || recording.current) return;

    recording.current = true;

    setPending(true);

    const expensePromise = addExpenseToParty(
      createSettlementExpense({
        name: isPartial
          ? t`Partial payment to ${toName}`
          : t({ message: `Paid debt to ${toName}` }),
        paidAt,
        fromId,
        toId,
        amount,
      }),
    );

    toast.promise(expensePromise, {
      loading: t`Recording payment...`,
      success: isPartial
        ? t`Partial payment recorded. ${remaining} remaining.`
        : t({ message: `Debt settled between ${fromName} and ${toName}!` }),
      error: t`Failed to record payment`,
    });

    void expensePromise.then(
      (expense) => {
        trackEvent("settlement_recorded");

        return navigate({
          to: "/party/$partyId/expense/$expenseId",
          params: {
            partyId: party.id,
            expenseId: expense.id,
          },
          replace: true,
        });
      },
      () => {
        recording.current = false;
        setPending(false);
      },
    );
  }

  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title={isFromMe ? t`Pay` : t`Received`} scrollOnMobile={!!activeCalculatorId} />

      <div className="px-safe-or-4 container flex flex-col gap-5 pt-4 pb-5">
        <div>
          <h2 className="text-xl font-semibold wrap-anywhere">
            {isFromMe ? <Trans>To {toName}</Trans> : <Trans>From {fromName}</Trans>}
          </h2>
          <CalculatorField
            name="amount"
            aria-label={
              isFromMe ? t`Amount to pay (${currency})` : t`Amount received (${currency})`
            }
            aria-describedby={error ? undefined : descriptionId}
            inputClassName="absolute inset-0 h-full bg-transparent text-transparent dark:bg-transparent dark:text-transparent"
            inputEndAdornment={
              <span
                aria-hidden="true"
                className="pointer-events-none relative flex min-h-14 items-center gap-3"
              >
                <span className="min-w-0 text-[2.5rem] leading-tight font-bold tracking-tight wrap-anywhere tabular-nums">
                  {paymentAmount}
                </span>
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-neutral-950/5 dark:bg-white/10">
                  <Icon icon="lucide.pencil" width={18} height={18} />
                </span>
              </span>
            }
            currency={currency}
            value={convertFromUnits(amount)}
            minValue={0}
            onChange={(value) => setAmount(convertToUnits(value))}
            isInvalid={!!error}
            errorMessage={error}
            isReadOnly={isPending}
            activeCalculatorId={activeCalculatorId}
            onOpenCalculator={openCalculator}
            onCloseCalculator={closeCalculator}
          />

          {!error && (
            <>
              <RowButton
                className="flex min-h-11 w-fit items-center gap-2 rounded-xl text-sm text-neutral-600 dark:text-neutral-400"
                aria-expanded={showInfo}
                onPress={() => setShowInfo(!showInfo)}
              >
                <span id={descriptionId}>
                  {isPartial ? (
                    <Trans>
                      {remaining} left of {maximum}
                    </Trans>
                  ) : (
                    <Trans>Full payment</Trans>
                  )}
                </span>
                <Icon icon="lucide.info" width={16} height={16} />
              </RowButton>
              {showInfo && (
                <p className="text-sm text-neutral-600 dark:text-neutral-400">
                  {!isPartial && <Trans>Enter a smaller amount for a partial payment.</Trans>}{" "}
                  <Trans>
                    We’ll update the group balances. Your next payment may be with someone else.
                  </Trans>
                </p>
              )}
            </>
          )}
        </div>
        {isFromMe && amountReady && !isPending && (
          <PaymentInstructions to={to} party={party} amount={amount} />
        )}
      </div>

      <div
        data-payment-footer
        className="navigation-footer px-safe-or-4 pb-safe-offset-4 sticky bottom-0 z-10 container mt-auto flex flex-col gap-3 pt-5"
      >
        <p className="text-center text-sm text-neutral-600 dark:text-neutral-400">
          <Trans>No money is sent.</Trans>
        </p>
        <Button
          color="accent"
          size="lg"
          className="h-auto min-h-14 py-3 font-semibold wrap-anywhere whitespace-normal"
          isDisabled={!amountReady}
          isPending={isPending}
          onPress={() => onRecordPayment(new Date())}
        >
          <Icon icon="lucide.circle-check" width={20} height={20} className="mr-2" />
          {error ? <Trans>Record payment</Trans> : <Trans>Record {paymentAmount}</Trans>}
        </Button>
      </div>
    </div>
  );
}

function PaymentInstructions({
  to,
  party,
  amount,
}: {
  to: PartyParticipant;
  party: Party;
  amount: number;
}) {
  const { name: partyName, currency } = party;
  const request = { amount, currency, concept: t({ message: `trizum balance for ${partyName}` }) };
  const methods = getPaymentMethods(to);

  return (
    <div className="surface divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10">
      {paymentMethodTypes.map((type) => {
        const details = methods[type];

        return details?.trim() ? (
          <PaymentMethodItem key={type} type={type} details={details} request={request} />
        ) : null;
      })}
      <CashItem />
    </div>
  );
}
