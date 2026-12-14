import { guardParticipatingInParty } from "#src/lib/guards.ts";
import { partyBalancesParent } from "#src/lib/routeParents.ts";
import { z } from "zod";
import { trackEvent } from "#src/lib/analytics.ts";
import { Trans } from "@lingui/react/macro";
import { t } from "@lingui/core/macro";
import { BackButton } from "#src/components/BackButton.tsx";
import { CurrencyText } from "#src/components/CurrencyText.tsx";
import { useCurrentParticipant } from "#src/hooks/useCurrentParticipant.ts";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { Alert, AlertDescription } from "@trizum/ui/Alert";
import { createFileRoute, useNavigate } from "@trizum/router";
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
}

export const Route = createFileRoute("/party_/$partyId/pay")({
  parent: partyBalancesParent,
  component: SettlementGuard,
  async loader({ context, params, location }) {
    await guardParticipatingInParty(params.partyId, context, location);
  },
  pendingComponent: PartyPendingComponent,
  validateSearch: (search): PaySearchParams => {
    const result = z
      .object({
        fromId: z.string().min(1),
        toId: z.string().min(1),
        amount: z.number().refine((amount) => amount !== 0),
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
    <div className="flex min-h-full flex-col">
      <div className="mt-safe container flex h-16 items-center px-2">
        <BackButton />
        <h1 className="max-h-12 truncate px-4 text-xl font-medium">
          <Trans>Pay</Trans>
        </h1>
      </div>
      <div className="container px-4 pt-4">
        <Alert variant="default">
          <Icon icon="lucide.badge-info" />
          <AlertDescription>
            {validPair ? (
              <Trans>Only the payer or recipient can mark this debt as paid.</Trans>
            ) : (
              <Trans>This debt is no longer available</Trans>
            )}
          </AlertDescription>
        </Alert>
      </div>
    </div>
  );
}

function RouteComponent() {
  const { fromId, toId, amount } = Route.useSearch();
  const { party, addExpenseToParty } = useCurrentParty();
  const me = useCurrentParticipant();
  const from = party.participants[fromId];
  const to = party.participants[toId];
  const isFromMe = fromId === me.id;
  const navigate = useNavigate();
  const fromName = from.name;
  const toName = to.name;

  const partyName = party.name;
  const paymentConcept = t({ message: `trizum balance for ${partyName}` });
  const methods = getPaymentMethods(to);
  const hasPaymentDetails = paymentMethodTypes.some((type) => methods[type]?.trim());

  function onMarkAsPaid() {
    const expensePromise = addExpenseToParty(
      createSettlementExpense({
        name: t({ message: `Paid debt to ${toName}` }),
        paidAt: new Date(),
        fromId,
        toId,
        amount,
      }),
    );

    toast.promise(expensePromise, {
      loading: t`Marking expense as paid...`,
      success: t({ message: `Debt settled between ${fromName} and ${toName}!` }),
      error: t`Failed to mark expense as paid`,
    });

    void expensePromise.then((expense) => {
      trackEvent("settlement_recorded");

      return navigate({
        to: "/party/$partyId/expense/$expenseId",
        params: {
          partyId: party.id,
          expenseId: expense.id,
        },
        replace: true,
      });
    });
  }

  return (
    <div className="flex min-h-full flex-col">
      <div className="mt-safe container flex h-16 items-center px-2">
        <BackButton />
        <h1 className="max-h-12 truncate px-4 text-xl font-medium">
          {isFromMe ? <Trans>Pay</Trans> : <Trans>Mark as paid</Trans>}
        </h1>
      </div>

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
            <CurrencyText currency={party.currency} amount={Math.abs(amount)} className="text-xl" />
          </div>
        </div>

        <Button color="accent" size="lg" className="font-semibold" onPress={onMarkAsPaid}>
          <Icon icon="lucide.circle-check" width={20} height={20} className="mr-2" />
          <Trans>Mark as paid</Trans>
        </Button>

        <h2 className="mt-2 text-xl font-semibold">
          <Trans>How to pay?</Trans>
        </h2>

        <p className="text-lg text-neutral-600 dark:text-neutral-400">
          <Trans>Send the money using one of the methods below, then mark this debt as paid.</Trans>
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
              <PaymentMethodItem
                key={type}
                type={type}
                details={details}
                request={{ amount, currency: party.currency, concept: paymentConcept }}
              />
            ) : null;
          })}
          <CashItem />
        </div>
      </div>

      <div className="h-16 shrink-0" />
    </div>
  );
}
