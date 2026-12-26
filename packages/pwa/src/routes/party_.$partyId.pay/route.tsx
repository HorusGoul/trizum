import { guardParticipatingInParty } from "#src/lib/guards.ts";
import { useState } from "react";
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
import { CurrencyText } from "#src/components/CurrencyText.tsx";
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
import { createSettlementExpense } from "#src/models/expense.ts";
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
  const { fromId, toId } = Route.useSearch();
  const { party } = useCurrentParty();
  const me = useCurrentParticipant();

  const validPair =
    fromId !== toId &&
    party.participants[fromId]?.id === fromId &&
    party.participants[toId]?.id === toId;

  if (validPair && (me.id === fromId || me.id === toId)) return <RouteComponent />;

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
  const amountReady = !error && activeCalculatorId !== "amount";

  function onRecordPayment(paidAt: Date) {
    if (!amountReady || isPending) return;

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
      () => setPending(false),
    );
  }

  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader
        title={isFromMe ? t`Pay` : t`Mark as paid`}
        scrollOnMobile={!!activeCalculatorId}
      />

      <div className="container flex flex-col gap-4 px-4 pt-4">
        <div className="surface flex rounded-3xl p-5">
          <div className="flex flex-1 flex-col">
            <span className="text-lg font-medium text-neutral-950 dark:text-neutral-50">
              {from.name} {fromId === me.id ? t`(me)` : ""}
            </span>
            <span className="text-sm text-neutral-600 dark:text-neutral-400">
              <Trans>owes</Trans>
            </span>
            <span className="text-lg font-medium text-neutral-950 dark:text-neutral-50">
              {to.name} {toId === me.id ? t`(me)` : ""}
            </span>
          </div>

          <div className="flex shrink-0 items-center">
            <CurrencyText currency={party.currency} amount={suggestedAmount} className="text-xl" />
          </div>
        </div>

        <CalculatorField
          name="amount"
          label={isFromMe ? t`Amount to pay (${currency})` : t`Amount received (${currency})`}
          currency={currency}
          value={convertFromUnits(amount)}
          minValue={0}
          onChange={(value) => setAmount(convertToUnits(value))}
          isInvalid={!!error}
          errorMessage={error}
          description={remaining && t`${remaining} remaining after this payment`}
          activeCalculatorId={activeCalculatorId}
          onOpenCalculator={openCalculator}
          onCloseCalculator={closeCalculator}
        />

        <p className="text-sm text-neutral-600 dark:text-neutral-400">
          <Trans>Recording a payment doesn’t send money.</Trans>{" "}
          {isPartial && (
            <Trans>
              We’ll update the group balances. Your next payment may be with someone else.
            </Trans>
          )}
        </p>
        <Button
          color="accent"
          size="lg"
          className="font-semibold"
          isDisabled={!amountReady}
          isPending={isPending}
          onPress={() => onRecordPayment(new Date())}
        >
          <Icon icon="lucide.circle-check" width={20} height={20} className="mr-2" />
          {isPartial ? <Trans>Record partial payment</Trans> : <Trans>Mark as paid</Trans>}
        </Button>

        {isFromMe && amountReady && <PaymentInstructions to={to} party={party} amount={amount} />}
      </div>

      <div className="h-16 shrink-0" />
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
  const paymentAmount = formatCurrencyAmount(amount, currency, "$0.00");
  const request = { amount, currency, concept: t({ message: `trizum balance for ${partyName}` }) };
  const methods = getPaymentMethods(to);
  const hasPaymentDetails = paymentMethodTypes.some((type) => methods[type]?.trim());

  return (
    <>
      <h2 className="mt-2 text-xl font-semibold">
        <Trans>How to pay?</Trans>
      </h2>

      <p className="text-lg text-neutral-600 dark:text-neutral-400">
        <Trans>
          Send {paymentAmount} using one of these methods, then record the payment here.
        </Trans>
      </p>

      {hasPaymentDetails ? (
        <Alert variant="info" role="note" className="py-2">
          <Icon icon="lucide.info" />
          <AlertDescription>
            <Trans>Hold to copy payment details.</Trans>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="surface divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10">
        {paymentMethodTypes.map((type) => {
          const details = methods[type];

          return details?.trim() ? (
            <PaymentMethodItem key={type} type={type} details={details} request={request} />
          ) : null;
        })}
        <CashItem />
      </div>
    </>
  );
}
