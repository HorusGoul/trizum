import { partyBalancesParent } from "#src/lib/routeParents.ts";
import { z } from "zod";
import { trackEvent } from "#src/lib/analytics.ts";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { createFileRoute, useNavigate } from "@trizum/router";
import { useStackCovered } from "@trizum/router/stack";
import { usePartyBalances } from "#src/hooks/usePartyBalances.ts";
import { simplifyBalanceTransactions } from "#src/models/expense.ts";
import { useReducer, useRef, useEffect } from "react";
import { PartyPendingComponent } from "#src/components/PartyPendingComponent.tsx";
import { useCurrentParticipant } from "#src/hooks/useCurrentParticipant.ts";
import {
  type EligibleDebtTransferParty,
  useEligibleDebtTransferParties,
} from "#src/hooks/useEligibleDebtTransferParties.ts";
import { useCurrentParty } from "#src/hooks/useParty.ts";
import { getDebtTransferParticipantMatch } from "#src/lib/debtTransfer.ts";
import { guardParticipatingInParty } from "#src/lib/guards.ts";
import type { PartyParticipant } from "#src/models/party.ts";
import { Button } from "@trizum/ui/Button";
import { getDuplicateParticipantNumbers } from "#src/lib/participantNames.ts";
import { DestinationList } from "./-components/DestinationList.js";
import { DestinationParticipants } from "./-components/DestinationParticipants.js";
import { DestinationPartyCard } from "./-components/DestinationPartyCard.js";
import { InlineAlert } from "./-components/InlineAlert.js";
import { TransferDebtLayout } from "./-components/TransferDebtLayout.js";
import { TransferReviewCard, TransferSummary } from "./-components/TransferReviewCard.js";
import { TransferSuccessState } from "./-components/TransferSuccessState.js";
import type { DestinationPartyOption } from "./-components/types.js";

interface TransferDebtSearchParams {
  fromId: string;
  toId: string;
  amount: number;
}

type TransferStep = "party" | "participant" | "confirm" | "success";

interface TransferDebtState {
  destinationPartyId: string;
  destinationParticipantId: string;
  step: TransferStep;
  partySelectionPrefilled: boolean;
  participantSelectionPrefilled: boolean;
  isSubmitting: boolean;
  expenseId?: string;
  failed?: boolean;
}

type TransferDebtAction =
  | {
      type: "destinationPartySelected";
      partyId: string;
      prefilledParticipantId: string;
    }
  | { type: "destinationParticipantSelected"; participantId: string }
  | { type: "stepRequested"; step: TransferStep }
  | { type: "submitStarted" }
  | { type: "submitSucceeded"; expenseId: string }
  | { type: "submitFailed" };

function getPrefilledParticipantId(option: DestinationPartyOption): string {
  return option.otherParticipants.length === 1 ? (option.otherParticipants[0]?.id ?? "") : "";
}

function createInitialTransferDebtState(
  destinationPartyOptions: DestinationPartyOption[],
): TransferDebtState {
  const prefilledParty = destinationPartyOptions.length === 1 ? destinationPartyOptions[0] : null;
  const prefilledParticipantId = prefilledParty ? getPrefilledParticipantId(prefilledParty) : "";

  if (!prefilledParty) {
    return {
      destinationPartyId: "",
      destinationParticipantId: "",
      step: "party",
      partySelectionPrefilled: false,
      participantSelectionPrefilled: false,
      isSubmitting: false,
    };
  }

  return {
    destinationPartyId: prefilledParty.id,
    destinationParticipantId: prefilledParticipantId,
    step: prefilledParticipantId ? "confirm" : "participant",
    partySelectionPrefilled: true,
    participantSelectionPrefilled: prefilledParticipantId !== "",
    isSubmitting: false,
  };
}

function transferDebtReducer(
  state: TransferDebtState,
  action: TransferDebtAction,
): TransferDebtState {
  switch (action.type) {
    case "destinationPartySelected":
      return {
        ...state,
        destinationPartyId: action.partyId,
        failed: false,
        destinationParticipantId: action.prefilledParticipantId,
        step: action.prefilledParticipantId ? "confirm" : "participant",
        partySelectionPrefilled: false,
        participantSelectionPrefilled: action.prefilledParticipantId !== "",
      };

    case "destinationParticipantSelected":
      return {
        ...state,
        destinationParticipantId: action.participantId,
        failed: false,
        step: "confirm",
        participantSelectionPrefilled: false,
      };

    case "stepRequested":
      return {
        ...state,
        step: action.step,
        failed: false,
      };

    case "submitStarted":
      return {
        ...state,
        isSubmitting: true,
        failed: false,
      };

    case "submitSucceeded":
      return {
        ...state,
        step: "success",
        expenseId: action.expenseId,
        isSubmitting: false,
      };

    case "submitFailed":
      return { ...state, failed: true, isSubmitting: false };
  }
}

function getVisibleTransferStep({
  step,
  hasSelectedDestinationParty,
  hasSelectedDestinationParticipant,
}: {
  step: TransferStep;
  hasSelectedDestinationParty: boolean;
  hasSelectedDestinationParticipant: boolean;
}): TransferStep {
  if (step === "success") {
    return "success";
  }

  if (!hasSelectedDestinationParty) {
    return "party";
  }

  if (step === "confirm" && !hasSelectedDestinationParticipant) {
    return "participant";
  }

  return step;
}

function getPreviousTransferStep({
  activeStep,
  partySelectionPrefilled,
  participantSelectionPrefilled,
}: {
  activeStep: TransferStep;
  partySelectionPrefilled: boolean;
  participantSelectionPrefilled: boolean;
}): TransferStep | null {
  if (activeStep === "confirm" && !participantSelectionPrefilled) {
    return "participant";
  }

  if ((activeStep === "confirm" || activeStep === "participant") && !partySelectionPrefilled) {
    return "party";
  }

  return null;
}

function getDestinationPartyOptions(
  eligibleDestinationParties: EligibleDebtTransferParty[],
  sourceName: string,
): DestinationPartyOption[] {
  return eligibleDestinationParties.map((entry) => {
    const otherParticipants = entry.otherParticipants;
    const participantById = new Map<string, PartyParticipant>();

    for (const participant of otherParticipants) {
      participantById.set(participant.id, participant);
    }

    const participantMatch = getDebtTransferParticipantMatch({
      sourceName,
      participants: otherParticipants,
    });

    const matchId = participantMatch.exactMatchParticipantId;

    const exactMatchParticipant =
      matchId &&
      !getDuplicateParticipantNumbers(Object.values(entry.party.participants)).has(matchId)
        ? (participantById.get(matchId) ?? null)
        : null;

    const recommendedParticipants: PartyParticipant[] = [];

    for (const participantId of participantMatch.recommendedParticipantIds) {
      const participant = participantById.get(participantId);

      if (participant) {
        recommendedParticipants.push(participant);
      }
    }

    return {
      id: entry.party.id,
      entry,
      currentParticipant: entry.currentParticipant,
      otherParticipants,
      exactMatchParticipant,
      recommendedParticipants,
    };
  });
}

export const Route = createFileRoute("/party_/$partyId/transfer-debt")({
  parent: partyBalancesParent,
  component: RouteComponent,
  errorComponent: () => (
    <TransferDebtLayout title={t`Transfer debt`}>
      <InlineAlert
        title={t`Something went wrong`}
        description={t`Go back and try again from the balances list.`}
      />
    </TransferDebtLayout>
  ),
  pendingComponent: PartyPendingComponent,
  validateSearch: (search): TransferDebtSearchParams => {
    const result = z
      .object({
        fromId: z.string().min(1),
        toId: z.string().min(1),
        amount: z.number().int().positive(),
      })
      .safeParse(search);

    if (!result.success) throw new Error(t`Missing search params`);

    return result.data;
  },
  async loader({ context, params, location }) {
    await guardParticipatingInParty(params.partyId, context, location);
  },
});

function RouteComponent() {
  const { fromId, toId, amount } = Route.useSearch();
  const { party, transferDebtToParty } = useCurrentParty();
  const currentParticipant = useCurrentParticipant();
  const eligibleDestinationParties = useEligibleDebtTransferParties();
  const navigate = useNavigate();

  const from = party.participants[fromId];
  const to = party.participants[toId];
  const isSupportedTransfer = fromId === currentParticipant.id;

  const destinationPartyOptions = getDestinationPartyOptions(
    eligibleDestinationParties,
    to?.name ?? "",
  );

  const [state, dispatch] = useReducer(
    transferDebtReducer,
    destinationPartyOptions,
    createInitialTransferDebtState,
  );

  const selectedDestinationParty = destinationPartyOptions.find(
    ({ id }) => id === state.destinationPartyId,
  );

  const destinationParticipants = selectedDestinationParty?.otherParticipants ?? [];

  const selectedDestinationCounterparty = destinationParticipants.find(
    (participant) => participant.id === state.destinationParticipantId,
  );

  const balances = usePartyBalances(party.id);

  const currentDebt = simplifyBalanceTransactions(balances).some(
    (tx) => tx.fromId === fromId && tx.toId === toId && Math.abs(tx.amount) === amount,
  );

  const covered = useStackCovered();
  const submitting = useRef(false);
  const expenseId = state.expenseId;
  useEffect(() => {
    if (!expenseId || covered) return;

    const timer = window.setTimeout(() => {
      void navigate({
        to: "/party/$partyId/expense/$expenseId",
        params: { partyId: party.id, expenseId },
        replace: true,
      });
    }, 1250);

    return () => window.clearTimeout(timer);
  }, [covered, expenseId, navigate, party.id]);

  if (state.step === "success") {
    return (
      <TransferDebtLayout step="success">
        <TransferSuccessState />
      </TransferDebtLayout>
    );
  }

  if (
    !from ||
    !to ||
    from.isArchived ||
    to.isArchived ||
    (isSupportedTransfer && !currentDebt && !state.isSubmitting)
  ) {
    return (
      <TransferDebtLayout title={t`Transfer debt`}>
        <InlineAlert
          title={t`This debt is no longer available`}
          description={t`Go back and try again from the balances list.`}
        />
      </TransferDebtLayout>
    );
  }

  if (!isSupportedTransfer) {
    return (
      <TransferDebtLayout title={t`Transfer debt`}>
        <InlineAlert
          title={t`Only your own debt can be transferred`}
          description={t`You can only transfer debt from actions where you are the one who owes the money.`}
        />
      </TransferDebtLayout>
    );
  }

  const destinationPartyName = selectedDestinationParty?.entry.party.name ?? "";

  const activeStep = getVisibleTransferStep({
    step: state.step,
    hasSelectedDestinationParty: !!selectedDestinationParty,
    hasSelectedDestinationParticipant: !!selectedDestinationCounterparty,
  });

  const pageTitle = activeStep === "confirm" ? t`Confirm transfer` : t`Transfer debt`;

  const previousStep = getPreviousTransferStep({
    activeStep,
    partySelectionPrefilled: state.partySelectionPrefilled,
    participantSelectionPrefilled: state.participantSelectionPrefilled,
  });

  const onBackPress = previousStep
    ? () => {
        dispatch({ type: "stepRequested", step: previousStep });
      }
    : undefined;

  async function onConfirmTransfer() {
    if (
      submitting.current ||
      covered ||
      !currentDebt ||
      !selectedDestinationParty ||
      !selectedDestinationCounterparty
    )
      return;
    submitting.current = true;

    try {
      dispatch({ type: "submitStarted" });

      const { originExpense } = await transferDebtToParty({
        destinationPartyId: selectedDestinationParty.entry.party.id,
        originDebtorId: fromId,
        originCreditorId: toId,
        destinationDebtorId: selectedDestinationParty.currentParticipant.id,
        destinationCreditorId: selectedDestinationCounterparty.id,
        amount,
        paidAt: new Date(),
        originExpenseName: t`Debt transfer to another party`,
        destinationExpenseName: t`Debt transfer from another party`,
      });

      dispatch({ type: "submitSucceeded", expenseId: originExpense.id });
    } catch {
      submitting.current = false;
      dispatch({ type: "submitFailed" });

      return;
    }

    trackEvent("debt_transferred");
  }

  const footer = activeStep === "confirm" && (
    <Button
      color="accent"
      size="lg"
      isPending={state.isSubmitting}
      onPress={() => void onConfirmTransfer()}
    >
      {state.failed ? <Trans>Try again</Trans> : <Trans>Confirm transfer</Trans>}
    </Button>
  );

  return (
    <TransferDebtLayout
      title={pageTitle}
      step={activeStep}
      onBackPress={state.isSubmitting ? () => {} : onBackPress}
      footer={footer}
    >
      <TransferSummary
        amount={amount}
        party={party}
        from={from}
        to={to}
        reviewing={activeStep === "confirm"}
      />
      {activeStep === "confirm" && selectedDestinationParty && selectedDestinationCounterparty ? (
        <>
          <TransferReviewCard
            origin={party}
            destination={selectedDestinationParty.entry.party}
            debtor={selectedDestinationParty.currentParticipant}
            creditor={selectedDestinationCounterparty}
          />
          {state.failed && (
            <InlineAlert
              title={t`Failed to transfer debt`}
              description={t`Check both parties before trying again.`}
            />
          )}
        </>
      ) : activeStep === "participant" && selectedDestinationParty ? (
        <section aria-labelledby="transfer-debt-participant-title">
          <h2
            id="transfer-debt-participant-title"
            className="mb-3 px-1 text-lg font-semibold tracking-tight"
          >
            <Trans>Who will you owe in {destinationPartyName}?</Trans>
          </h2>
          <DestinationParticipants
            option={selectedDestinationParty}
            onSelect={(participantId) =>
              dispatch({ type: "destinationParticipantSelected", participantId })
            }
          />
        </section>
      ) : destinationPartyOptions.length === 0 ? (
        <InlineAlert
          title={t`No destination party available`}
          description={t`Choose another active party with the same currency and at least one other participant.`}
        />
      ) : (
        <section aria-labelledby="transfer-debt-party-title">
          <h2
            id="transfer-debt-party-title"
            className="mb-3 px-1 text-lg font-semibold tracking-tight"
          >
            <Trans>Choose a destination party</Trans>
          </h2>
          <DestinationList
            items={destinationPartyOptions}
            suggested={destinationPartyOptions.filter((option) => option.exactMatchParticipant)}
            otherHeading={t`Other parties`}
          >
            {(option) => (
              <DestinationPartyCard
                key={option.id}
                option={option}
                onPress={() =>
                  dispatch({
                    type: "destinationPartySelected",
                    partyId: option.id,
                    prefilledParticipantId: getPrefilledParticipantId(option),
                  })
                }
              />
            )}
          </DestinationList>
        </section>
      )}
    </TransferDebtLayout>
  );
}
